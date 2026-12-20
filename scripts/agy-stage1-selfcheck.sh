#!/usr/bin/env bash
# agy-stage1-selfcheck.sh — DIR-121 Stage-1 analogue for the Google Antigravity CLI (`agy`):
# "can an INSTALLED agy, launched from a NESTED project directory, discover quay's canonical
# operator skill AND bring up the existing provider-neutral quay MCP server?"
# (gap-agy-cli-quay-mcp-stage1, AC3/AC4/AC5.)
#
# ── WHAT THIS PROVES, AND WHAT IT DELIBERATELY DOES NOT ───────────────────────────────────────────
# The stage-1 deliverable is measured, not asserted. This check wires the four mechanical readings
# that together mean "agy really did it":
#   1. STATIC packaging shape    — plugin/agy/ is an agy plugin (manifest + MCP config) that carries
#      EVERY skill plugin/hosts.json declares as portable (the same set the Codex package ships),
#      each one a SYMLINK into plugin/skills (one policy, no second copy), and an MCP declaration
#      naming the SAME stable dist as plugin/.mcp.json (no second server definition).
#      ⛔ The skill SET is READ from plugin/hosts.json (portableSkills) — hard-coding ONE skill name
#      here is what let the package sit at 1/12 while the declaration said 12 (the defect this task
#      closes). agy does NOT rename a packaged skill: `packages` frontmatter name must match the
#      folder name or `validate --strict` fails on the mismatch warning (measured 2026-12-07 on
#      agy 1.5.25: `name "init" doesn't match its folder "quay-init"`), so the agy package uses the
#      CANONICAL directory names (the Codex package's init -> quay-init rename is Codex-only).
#   2. `agy plugin validate --strict` — the installed validator's own verdict (strict = warnings fail),
#      and its component tally must EQUAL the declaration (skills == declared, mcpServers == 1).
#   3. a REAL install            — staged with the shared-skill symlinks DEREFERENCED, because
#      `agy plugin install` refuses any symlink that escapes the plugin root (measured, 1.5.22);
#      the `~` prefix in the tracked MCP config is expanded in the INSTALLED copy only (agy does not
#      expand `~` in `args`, and a tracked file must not pin one machine's $HOME). The INSTALLED
#      directory must then carry every declared skill.
#   4. a REAL session            — `agy` is launched from a nested directory and must leave behind its
#      OWN record of the MCP handshake: `~/.gemini/antigravity-cli/mcp/<server>/<tool>.json`, one file
#      per tool it listed. That is a direct reading (agy writes it only after a successful connect +
#      tools/list), so a server that fails to initialize cannot pass as "configured".
#      ⛔ `tools/list` alone is NOT the call path (task 6b): a real `tools/call` is required, made by
#      the probe and consumed here; a list-only reading is NOT-EVALUATED, never a pass.
#
# ⛔ Deliberately OUT of scope (Stage 1): resident sessions, ACP, dispatch, automated lifecycle
#    authority, model/reasoning/sandbox/approval defaults, and any agy/x provider branch in Core
#    (the last one is asserted below — Core must stay host-agnostic).
#
# Exit: 0 = every check passed · 1 = a check failed · 3 = could not evaluate (agy missing / not
#       authenticated / no stable dist / the declaration unreadable / --no-install / --no-register)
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
HOSTS_FILE="${REPO_ROOT}/plugin/hosts.json"
STABLE_DIST="${HOME}/.local/share/quay/quay.js"
AGY="${AGY_BIN:-agy}"
NESTED="$REPO_ROOT/packages/quay/src"
[ -d "$NESTED" ] || NESTED="$REPO_ROOT"

# ── the DECLARED portable set — ASKED, never re-listed ──────────────────────────────────────────
# plugin/hosts.json is the ONE declaration; gate-script-lib.sh's hosts_declared_portable_skills is
# the ONE reader the two host self-checks share (the sibling codex-stage1-selfcheck.sh asks the same
# function). A skill list copied into either script would be the second source this repo already
# deleted once (plugin/codex-skills.json) — gap-host-verification-parity AC4.
# A set that parses to ZERO is NOT-EVALUATED, never a green: with no declared set nothing below is checked.
. "${SCRIPT_DIR}/gate-script-lib.sh"
PORTABLE_NAMES=()
while IFS= read -r _name; do
  [ -n "$_name" ] && PORTABLE_NAMES+=("$_name")
done < <(hosts_declared_portable_skills "$HOSTS_FILE")
DECLARED="${#PORTABLE_NAMES[@]}"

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
NOT_EVALUATED=()
pass() { printf 'PASS: %s\n' "$*"; }
bad() { printf 'FAIL: %s\n' "$*"; RESULT_STATE="fail"; FAILURES+=("$*"); }
skip() { printf 'SKIP: %s\n' "$*"; NOT_EVALUATED+=("$*"); }
note() { printf 'note: %s\n' "$*"; NOTES+=("$*"); }

echo "=== agy-stage1-selfcheck (repo root: $REPO_ROOT) ==="
if [ "$DECLARED" -eq 0 ]; then
  skip "plugin/hosts.json portableSkills parsed to ZERO entries (${HOSTS_FILE}) — the declared skill set could not be parsed, so the package cannot be judged"
else
  note "declared portable skills (${DECLARED}): ${PORTABLE_NAMES[*]}"
fi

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

# The manifest's REQUIRED fields are judged STRUCTURALLY by the validator itself: `agy plugin
# validate --strict` reports an error for a missing/empty `name` and a WARNING for a missing
# `version` (and --strict fails on warnings). These textual checks are the cheap pre-flight —
# deliberately POSITIONAL (the field name inside the JSON), never a prose keyword match.
if grep -Eq '"name"[[:space:]]*:[[:space:]]*"[^"]+"' "$PLUGIN_AGY/plugin.json" 2>/dev/null; then
  pass "plugin.json declares a name"
else
  bad "plugin.json declares no name"
fi
if grep -Eq '"version"[[:space:]]*:[[:space:]]*"[^"]+"' "$PLUGIN_AGY/plugin.json" 2>/dev/null; then
  pass "plugin.json declares a version (agy strict mode fails on a versionless manifest)"
else
  bad "plugin.json declares no version — agy plugin validate --strict fails on that warning"
fi

# mcp_config.json must be agy's shape (an `mcpServers` map) and must name the SAME stable,
# version-independent dist the Codex surface uses — never a machine-specific checkout path.
MCP_SHAPE_OK=1
for pat in '"mcpServers"[[:space:]]*:' '"quay"[[:space:]]*:' '\.local/share/quay/' '"mcp"'; do
  grep -Eq "$pat" "$PLUGIN_AGY/mcp_config.json" 2>/dev/null || MCP_SHAPE_OK=0
done
if grep -Eq '"(/home|/Users|/data|/tmp)/' "$PLUGIN_AGY/mcp_config.json" 2>/dev/null; then
  bad "mcp_config.json pins a machine-absolute path — the tracked file must stay portable"
elif [ "$MCP_SHAPE_OK" -eq 1 ]; then
  pass "mcp_config.json declares mcpServers.quay -> the stable dist (~/.local/share/quay/...) with the mcp subcommand"
else
  bad "mcp_config.json lacks one of: the mcpServers shape, the quay entry, the stable dist path, the mcp subcommand"
fi

# One policy, not two: every DECLARED skill the package carries MUST be a symlink into the canonical
# skills dir. The set is read from plugin/hosts.json (see the top), never hard-coded here.
PACKAGE_SKILLS_OK=0
for _skill in "${PORTABLE_NAMES[@]}"; do
  _link="$PLUGIN_AGY/skills/$_skill"
  _canonical="$REPO_ROOT/plugin/skills/$_skill"
  if [ ! -L "$_link" ]; then
    if [ -e "$_link" ]; then
      bad "plugin/agy/skills/$_skill is not a symlink — a real file here is a SECOND policy copy"
    else
      bad "plugin/agy/skills/$_skill is MISSING — declared portable in plugin/hosts.json but not packaged"
    fi
  elif [ ! -f "$_link/SKILL.md" ]; then
    bad "plugin/agy/skills/$_skill is a symlink that does not resolve to a directory containing SKILL.md"
  elif [ "$(readlink -f "$_link")" != "$(readlink -f "$_canonical")" ]; then
    bad "plugin/agy/skills/$_skill resolves to $(readlink -f "$_link"), not the canonical plugin/skills/$_skill"
  else
    PACKAGE_SKILLS_OK=$((PACKAGE_SKILLS_OK + 1))
  fi
done
if [ "$DECLARED" -gt 0 ] && [ "$PACKAGE_SKILLS_OK" -eq "$DECLARED" ]; then
  pass "plugin/agy/skills carries ${PACKAGE_SKILLS_OK}/${DECLARED} declared skills, each a symlink into plugin/skills (single source)"
fi
# A SECOND route to the same drift: any literal SKILL.md under the package is a copy by definition.
SECOND_COPY="$(find "$PLUGIN_AGY/skills" -name SKILL.md -type f 2>/dev/null | head -3)"
if [ -n "$SECOND_COPY" ]; then
  bad "a literal SKILL.md lives under plugin/agy/skills (second policy copy): $(echo "$SECOND_COPY" | tr '\n' ' ')"
else
  pass "no literal SKILL.md under plugin/agy/skills (the policy is shared, not duplicated)"
fi

# Core must stay host-agnostic: no agy/Antigravity BRANCH in the product packages.
#
# ⛔ NOT re-implemented here (硬规则 5b). The predicate lives in ONE place —
# plugin/scripts/checker-lib.ts#hostNameBranchLines (code positions + host-literal branch shapes) —
# and is consumed by ${CLAUDE_PLUGIN_ROOT}/scripts/dist/host-parity-check.js (`core.noAgyBranch`) and by
# plugin/test/agy-stage1-adapter.test.mjs A4. The grep this block used to carry was a SECOND
# implementation with different position semantics (it counted user-facing strings as branches); it
# drifted on 2026-12-07, when `quay init` began printing per-host install instructions, and reported
# those strings as a defect. Two implementations of one invariant IS the defect: the shell side
# keeps the pointer, the TS side keeps the judgement.
note "Core host-agnosticism is judged in ONE place: host-parity-check core.noAgyBranch + agy-stage1-adapter A4 (checker-lib#hostNameBranchLines)"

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
# The validator's own component tally, read POSITIONALLY from its JSON (agy 1.5.22 shape).
VALIDATE_SKILLS="$(printf '%s' "$VALIDATE_JSON" | grep -o '"skills"[[:space:]]*:[[:space:]]*[0-9]*' | head -1 | grep -o '[0-9]*$')"
VALIDATE_MCP="$(printf '%s' "$VALIDATE_JSON" | grep -o '"mcpServers"[[:space:]]*:[[:space:]]*[0-9]*' | head -1 | grep -o '[0-9]*$')"
VALIDATE_SKILLS="${VALIDATE_SKILLS:-0}"
VALIDATE_MCP="${VALIDATE_MCP:-0}"
COUNTS="skills=${VALIDATE_SKILLS} mcpServers=${VALIDATE_MCP}"
note "validator components: $COUNTS"
if [ "$DECLARED" -gt 0 ] && [ "$VALIDATE_SKILLS" -eq "$DECLARED" ]; then
  pass "the validator sees ${VALIDATE_SKILLS}/${DECLARED} declared skills in the package"
else
  bad "the validator sees ${VALIDATE_SKILLS} skill(s), the declaration names ${DECLARED} — the package and plugin/hosts.json disagree"
fi
if [ "$VALIDATE_MCP" -eq 1 ]; then
  pass "the validator sees exactly 1 MCP server in the package"
elif [ "$VALIDATE_MCP" -eq 0 ]; then
  bad "the validator sees no MCP server in the package"
else
  bad "the validator sees ${VALIDATE_MCP} MCP servers; the package must declare exactly 1"
fi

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
    pass "agy plugin install succeeded: $(printf '%s' "$INSTALL_OUT" | tr '\n' ' ' | sed 's/  */ /g' | head -c 300)"
  else
    bad "agy plugin install failed: $(printf '%s' "$INSTALL_OUT" | head -c 400)"
  fi
  # MEASURED TRAP (agy 1.5.22/1.5.23): the INSTALLER reads mcp_config.json as STRICT JSON while the
  # VALIDATOR tolerates comments — so a commented declaration passes `validate --strict` and is then
  # silently dropped by `install` (the skill installs, the server does not, exit code still 0).
  # "installed the skill" is therefore NOT evidence that the server was packaged: the install report
  # must name the server too.
  if printf '%s' "$INSTALL_OUT" | grep -qi 'mcpServers'; then
    pass "the install report confirms the MCP server was packaged (not silently skipped)"
  else
    bad "agy plugin install packaged no MCP server — most likely mcp_config.json is not STRICT JSON (the installer, unlike the validator, rejects comments)"
  fi
  # The INSTALLED directory is what the loader actually reads: a package that validated but installed
  # only part of its skills is the same drift one layer down, so walk the installed tree too.
  INSTALLED_DIR="${HOME}/.gemini/config/plugins/${PLUGIN_NAME}"
  INSTALLED_SKILLS=0
  for _skill in "${PORTABLE_NAMES[@]}"; do
    [ -f "${INSTALLED_DIR}/skills/${_skill}/SKILL.md" ] && INSTALLED_SKILLS=$((INSTALLED_SKILLS + 1))
  done
  if [ "$DECLARED" -gt 0 ] && [ "$INSTALLED_SKILLS" -eq "$DECLARED" ]; then
    pass "the INSTALLED package carries ${INSTALLED_SKILLS}/${DECLARED} declared skills under ${INSTALLED_DIR}/skills"
  else
    bad "the installed package carries ${INSTALLED_SKILLS}/${DECLARED} declared skills under ${INSTALLED_DIR}/skills"
  fi
  if "$AGY" plugin list --json 2>/dev/null | grep -Eq '"name"[[:space:]]*:[[:space:]]*"'${PLUGIN_NAME}'"'; then
    pass "agy plugin list reports the installed '${PLUGIN_NAME}' plugin (the loader sees it, not just the disk)"
  else
    bad "agy plugin list does not report '${PLUGIN_NAME}' after install"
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
  # An UNAUTHENTICATED client is a missing READING, not a compatibility failure (hard rule 6): it
  # cannot say anything about the package or the server, so the live checks are NOT-EVALUATED and the
  # run must never be reported as a pass or as a package defect.
  if printf '%s' "$RUN_OUT" | grep -Eqi 'authentication failed|not authenticated|Authentication required'; then
    skip "agy is not authenticated — the live session reading cannot be taken (re-run after: agy login)"
  else
  # stream-json emits one NDJSON object per line; the first `"event":"init"` line carries the cwd.
  SESSION_CWD="$(printf '%s' "$RUN_OUT" | grep -m1 '"event":"init"' | grep -o '"cwd":"[^"]*"' | head -1 | sed 's/^"cwd":"//; s/"$//')"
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

  # ── 6b. THE CALL PATH, not just the LIST path ────────────────────────────────────────────────
  # agy's per-tool files are produced by `tools/list`. They prove the server ANSWERED A LIST; they
  # say nothing about `tools/call`, which is the path a real session uses AND the path the stdout
  # pollution was measured on (a progress line arrived at stdout index 1, the call response at
  # index 2 — a strict client is gone by then). So the evidence is only `compatible` with ≥1
  # SUCCESSFUL call; a tools/list-only reading is NOT-EVALUATED (three-valued, hard rule 3b), never
  # a pass. The call is made by the PROBE (one implementation, 硬规则 5b), consumed here.
  #
  # `--no-live` on purpose: this block judges the call path, not agy's spawn cwd (Stage 6 above and
  # the probe's own live mode own that), so we avoid spawning agy twice for one reading.
  # `--call-status` prints ONE token and exits 0: the judgement stays in the TS probe (硬规则 5b —
  # a second, inline copy of the report parser here would be the drift this repo deletes on sight).
  # ⛔ `--agy "$AGY"` is NOT decoration: the probe defaults to a PATH lookup for `agy`, while this
  # script has been driving the client named by `AGY_BIN` all along. On a host where `agy` is not on
  # PATH the probe could not find it, returned before the handshake, and the token degraded to
  # `no-call` — a statement about the SERVER produced by the ABSENCE OF THE CLIENT (measured
  # 2026-12-16 in the CI-equivalent host: `=== RESULT: NOT-EVALUATED … the server exposes no init
  # tool`). Forwarding the SAME client makes the premise constructible on every host.
  CALL_STATE="$(node --experimental-strip-types "$SCRIPT_DIR/dist/agy-mcp-path-probe.js" --project "$REPO_ROOT" --cwd "$NESTED" --server "$PLUGIN_NAME" --agy "$AGY" --no-live --call-status --timeout 60 2>/dev/null | head -1 | tr -d '[:space:]')"
  case "$CALL_STATE" in
    ok:*)      pass "the probe completed a real tools/call (${CALL_STATE#ok:}) with a clean stdout — the call path is live, not merely listed" ;;
    impure:*)  bad "the server wrote ${CALL_STATE#impure:} non-JSON line(s) to stdout — a strict client (agy's mcp_manager.go:2233) drops this whole server" ;;
    call-failed:*) skip "a real tools/call was made but FAILED (${CALL_STATE#call-failed:}) — the call path is not proven" ;;
    no-call)   skip "no real tools/call was made (the server's tools/list carried no callable tool) — a tools/list-only reading is not a call-path reading" ;;
    *)         skip "the probe produced no readable call-status token — the call path could not be evaluated" ;;
  esac
  if [ "$DO_INSTALL" -eq 1 ]; then
    PLUGIN_TOOL_COUNT="$(ls "$PLUGIN_TOOLS"/*.json 2>/dev/null | wc -l | tr -d ' ')"
    if [ "${PLUGIN_TOOL_COUNT:-0}" -gt 0 ]; then
      pass "the INSTALLED package also spawned its own server ('$PLUGIN_NAME\_$PLUGIN_NAME', $PLUGIN_TOOL_COUNT tool(s)) — the package is live, not merely valid"
      note "plugin-scoped servers run with the plugin directory as cwd (measured), so they see the bootstrap tools only — the workspace-aware path is the user-level registration above"
    else
      bad "the installed package's server (${PLUGIN_NAME}_${PLUGIN_NAME}) left no tool schemas — the package did not connect"
    fi
  fi
  fi
else
  skip "--no-register: no live session was run"
fi

# ── 7. the exact command a reader must be able to reproduce (AC5) ───────────────────────────────
note "reproduce with: bash plugin/scripts/agy-stage1-selfcheck.sh"
note "focused tests: node --test plugin/test/agy-stage1-adapter.test.mjs"

if [ "$JSON" -eq 1 ]; then
  printf '{"agyVersion": "%s", "result": "%s", "declaredSkills": %d, "failures": [' "$AGY_VERSION" "$RESULT_STATE" "$DECLARED"
  _first=1
  for f in "${FAILURES[@]:-}"; do
    [ -z "$f" ] && continue
    [ "$_first" -eq 0 ] && printf ', '
    printf '%s' "$f" | sed 's/\\/\\\\/g; s/"/\\"/g' | tr -d '\n' | sed 's/^/"/; s/$/"/'
    _first=0
  done
  printf '], "notEvaluated": ['
  _first=1
  for s in "${NOT_EVALUATED[@]:-}"; do
    [ -z "$s" ] && continue
    [ "$_first" -eq 0 ] && printf ', '
    printf '%s' "$s" | sed 's/\\/\\\\/g; s/"/\\"/g' | tr -d '\n' | sed 's/^/"/; s/$/"/'
    _first=0
  done
  printf ']}\n'
fi

if [ "${#FAILURES[@]}" -gt 0 ]; then
  echo "=== RESULT: FAIL (agy $AGY_VERSION) ==="
  exit 1
fi
# No failure, but a reading could not be taken (agy missing/unauthenticated, no stable dist, a
# skipped install/register): that is NOT-EVALUATED, never a pass (hard rule 3b/6).
if [ "${#NOT_EVALUATED[@]}" -gt 0 ]; then
  for s in "${NOT_EVALUATED[@]}"; do printf 'NOT-EVALUATED: %s\n' "$s"; done
  echo "=== RESULT: NOT-EVALUATED (agy $AGY_VERSION; ${#NOT_EVALUATED[@]} unread item(s)) ==="
  exit 3
fi
echo "=== RESULT: PASS (agy $AGY_VERSION; ${DECLARED}/${DECLARED} declared skills, MCP server connected) ==="
exit 0
