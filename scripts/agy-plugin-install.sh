#!/usr/bin/env bash
# agy-plugin-install.sh — the REPEATABLE install / verify entry for quay's agy plugin package
# (tasks/gap-agy-package-portable-skills-and-install, AC3/AC4).
#
# WHY THIS EXISTS: `plugin/agy/skills/` used to carry ONE skill (quay-task-operator) while the
# declaration (plugin/hosts.json portableSkills) names TWELVE, and `agy plugin list` on this host was
# empty — so an agy session in another project had the quay MCP server and NO quay skill. The package
# is now complete, and this script is the ONE repeatable way to install it and to MEASURE what
# landed. The readings it prints are the host's own (`agy plugin validate`, `agy plugin list`,
# `agy mcp list`, and the installed directory tree), never this script's intentions.
#
# WHAT IT DOES (default mode = install):
#   1. validates the SOURCE package with `agy plugin validate --strict` (strict: a warning fails);
#   2. STAGES a copy with every skill symlink DEREFERENCED (`cp -RL`) — measured on agy 1.5.22/1.5.25:
#      `agy plugin install` refuses a symlink escaping the plugin root — and expands the tracked
#      `~/.local/share/quay/` MCP path in the INSTALLED copy only (agy does not expand `~` in args;
#      the tracked file must stay machine-portable);
#   2b. CARRIES the SKILL RUNTIME CLOSURE (task gap-portable-skill-runtime-closure): the publish
#      rewrite turns each `scripts/X.ts` reference into `scripts/dist/X.js` and deletes the raw .ts,
#      so the staged skill bodies name runtime files the package must itself carry. The required set
#      is DERIVED from those bodies (patterns declared once in plugin/hosts.json skillRuntimeClosure)
#      and copied from the package's sibling root into the staged package; the INSTALLED package is
#      then judged with NO source root, so a bundle present only in the stable CLI/MCP dist is a
#      named failure — stable dist is never an agy plugin root;
#   3. `agy plugin install <stage>`, then checks the install report NAMES the MCP server — the
#      installer (unlike the validator) reads mcp_config.json as STRICT JSON and silently drops a
#      commented declaration while still exiting 0;
#   3b. CARRIES THE SKILL REFERENCE CLOSURE: every `references/<dir>/<file>.md` a skill body points
#      at ("Read `references/x.md` when …") must exist relative to that skill's own directory in
#      the package being judged. The set is DERIVED from the bodies; a pointer to a file that did
#      not travel is a dead end an agent follows and finds nothing.
#   4. idempotently registers the USER-level MCP server (`agy mcp list` first, then `agy mcp add`).
#      Measured: a user-level server is spawned with the SESSION cwd (what Core's findConfig needs),
#      a plugin-level one with the installed plugin directory;
#   5. judges the result (the same readings `--verify` takes) and prints them.
#
# MODES
#   --dry-run   print the declared skill set, the per-skill package check and every command that
#               would run — and WRITE NOTHING (no staging dir, no install, no `agy mcp add`).
#   --verify    judge an EXISTING install: the installed package carries every declared skill, every
#               `references/` file its bodies point at, the installed MCP declaration names the
#               server, `agy mcp list` carries the user-level registration, and the validator's own
#               tally agrees with the declaration. Missing package / skill / reference ⇒ non-zero.
#
# THREE-VALUED, NEVER BOOLEAN (hard rule 3b): a reading that could not be taken (agy missing, the
# declaration unreadable, no stable dist for the user-level registration) is NOT-EVALUATED (exit 3),
# never folded into a pass. Exit 0 = every check passed · 1 = a reading disagrees · 2 = usage ·
# 3 = not evaluated.
#
# Usage: bash plugin/scripts/agy-plugin-install.sh [--package <dir>] [--hosts <file>]
#        [--dist-root <dir>] [--agy <path>] [--dry-run] [--verify] [--no-register]
#        [--uninstall] [--unregister] [--timeout <seconds>]
#   --package <dir>     the package to install/judge (default: this repo's plugin/agy). For a
#                       release artifact pass <artifact>/agy.
#   --hosts <file>      the declaration to read the skill set from (default: the package's SIBLING
#                       hosts.json — plugin/hosts.json in the repo, <artifact>/hosts.json on the
#                       artifact, since the artifact root IS the plugin tree)
#   --dist-root <dir>   refresh the stable dist (~/.local/share/quay/) from THIS tree before the
#                       user-level registration (the publish flow passes the assembled artifact, so
#                       an install never ships the dev checkout's possibly-stale dist)
#   --agy <path>        the agy binary (default: `agy` on PATH)
#   --no-register       skip the user-level `agy mcp add` step (the plugin-level server stays)
#   --uninstall         uninstall the plugin and exit (no install, no verify). The user-level MCP
#                       registration is LEFT ALONE: it may pre-date the install, so removing it by
#                       default would delete state this tool never created.
#   --unregister        remove the user-level MCP registration (only meaningful with --uninstall)
#   --timeout <secs>    per agy command (default: 180)

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [参数…]"; fi
  exit 0
fi
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd -P)"
PACKAGE="${REPO_ROOT}/plugin/agy"
HOSTS_FILE=""
DIST_ROOT=""
AGY="${AGY_BIN:-agy}"
MODE="install"
DO_REGISTER=1
DO_UNINSTALL=0
DO_UNREGISTER=0
TIMEOUT_SEC=180
while [ $# -gt 0 ]; do
  case "$1" in
    --package) PACKAGE="$2"; shift 2 ;;
    --hosts) HOSTS_FILE="$2"; shift 2 ;;
    --dist-root) DIST_ROOT="$2"; shift 2 ;;
    --agy) AGY="$2"; shift 2 ;;
    --dry-run) MODE="dry-run"; shift ;;
    --verify) MODE="verify"; shift ;;
    --no-register) DO_REGISTER=0; shift ;;
    --uninstall) DO_UNINSTALL=1; shift ;;
    --unregister) DO_UNREGISTER=1; shift ;;
    --timeout) TIMEOUT_SEC="$2"; shift 2 ;;
    *) echo "agy-plugin-install: unknown argument: $1" >&2; exit 2 ;;
  esac
done

PLUGIN_NAME="quay"
STABLE_DIST="${HOME}/.local/share/quay/quay.js"
INSTALLED_DIR="${HOME}/.gemini/config/plugins/${PLUGIN_NAME}"
AGY_CMD="$(command -v "$AGY" 2>/dev/null || true)"

FAILURES=()
NOT_EVALUATED=()
pass() { printf 'PASS: %s\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*"; FAILURES+=("$*"); }
skip() { printf 'SKIP: %s\n' "$*"; NOT_EVALUATED+=("$*"); }
note() { printf 'note: %s\n' "$*"; }

# ── the declared portable set (plugin/hosts.json is the ONE declaration; this consumes it) ───────
# Pure bash/sed/grep on purpose: an embedded node/jq call would put this whole file on the shell
# census's embedded-interpreter axis for one array read, and the declaration's shape is fixed by
# name (portableSkills entries are `{ "name": … }` / `{ "name": …, "packageName": … }`).
if [ -z "$HOSTS_FILE" ]; then
  HOSTS_FILE="$(dirname "$PACKAGE")/hosts.json"
fi
PORTABLE_NAMES=()
if [ ! -s "$HOSTS_FILE" ]; then
  skip "no declaration at ${HOSTS_FILE} — the portable skill set cannot be read, so nothing here is judged"
else
  while IFS= read -r _name; do
    [ -n "$_name" ] && PORTABLE_NAMES+=("$_name")
  done < <(sed -n '/"portableSkills"[[:space:]]*:/,/"hostOnlySkills"[[:space:]]*:/p' "$HOSTS_FILE" 2>/dev/null \
             | grep -o '"name"[[:space:]]*:[[:space:]]*"[^"]\+"' 2>/dev/null \
             | sed 's/.*:[[:space:]]*"\([^"]*\)".*/\1/')
  if [ "${#PORTABLE_NAMES[@]}" -eq 0 ]; then
    skip "${HOSTS_FILE}: portableSkills parsed to ZERO entries — an empty declaration is not a green one (nothing would be checked)"
  else
    note "declared portable skills (${#PORTABLE_NAMES[@]}): ${PORTABLE_NAMES[*]}"
  fi
fi
DECLARED="${#PORTABLE_NAMES[@]}"

# ── the skill RUNTIME CLOSURE (task gap-portable-skill-runtime-closure) ──────────────────────────
# A portable skill's prose names plugin tools; the publish rewrite turns those into
# `${CLAUDE_PLUGIN_ROOT}/scripts/dist/<name>.js` and DELETES the raw `.ts`. A package assembled from
# the skill DIRECTORIES alone therefore ships references to files it does not carry — and an
# installed package that fell back to the stable CLI/MCP dist for them would be resolving a DIFFERENT
# install surface as its plugin root.
#
# The required set is DERIVED from the package's own skill bodies; ⛔ there is no bundle-name list
# here (or anywhere). The three patterns are read from plugin/hosts.json's `skillRuntimeClosure`
# block — the SAME strings ${CLAUDE_PLUGIN_ROOT}/scripts/dist/codex-plugin-package.js compiles (硬规则 5b: one text,
# two readers; they are backslash-free POSIX ERE precisely so grep -E and JS RegExp agree).
closure_pattern() {
  sed -n 's/.*"'"$1"'"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$HOSTS_FILE" 2>/dev/null | head -1
}
RE_PUBLISHED_CODE="$(closure_pattern publishedCode)"
RE_PUBLISHED_DATA="$(closure_pattern publishedData)"
RE_PREPUBLISH="$(closure_pattern prePublish)"

# The plugin-root-relative paths the package's skill bodies reference, in each form.
# `-R` follows the package's own skill SYMLINKS (the whole point of the package layout), `-I` keeps
# binary files out, `-h` drops filenames so the sed below only has to strip the anchor.
published_refs() {
  [ -n "${RE_PUBLISHED_CODE}${RE_PUBLISHED_DATA}" ] || return 0
  grep -RhoIE "$RE_PUBLISHED_CODE|$RE_PUBLISHED_DATA" "$1/skills" 2>/dev/null \
    | sed -E 's#^[$][{](CLAUDE_)?PLUGIN_ROOT[}]/##' | sort -u
}
prepublish_refs() {
  [ -n "$RE_PREPUBLISH" ] || return 0
  grep -RhoIE "$RE_PREPUBLISH" "$1/skills" 2>/dev/null \
    | sed -E 's#^([$][{](CLAUDE_)?PLUGIN_ROOT[}]|plugin)/##' | sort -u
}

# Judge one package boundary. $1 = the directory that must carry the files, $2 = label,
# $3 = optional SOURCE root where a file may instead live before it is staged (a source package's
# sibling plugin/artifact root). An INSTALLED package passes no $3 on purpose: it must resolve its
# OWN scripts, never another tree's (DoD).
judge_runtime_closure() {
  local dir="$1" label="$2" srcroot="${3:-}" ref total=0 bad=0
  while IFS= read -r ref; do
    [ -n "$ref" ] || continue
    total=$((total + 1))
    [ -f "${dir}/${ref}" ] && continue
    if [ -n "$srcroot" ] && [ -f "${srcroot}/${ref}" ]; then continue; fi
    fail "${label}: skill runtime file '${ref}' is referenced by the package's portable skills but absent from ${dir}${srcroot:+ and from ${srcroot}}"
    bad=$((bad + 1))
  done < <(published_refs "$dir")
  while IFS= read -r ref; do
    [ -n "$ref" ] || continue
    total=$((total + 1))
    [ -f "${dir}/${ref}" ] && continue
    if [ -n "$srcroot" ] && [ -f "${srcroot}/${ref}" ]; then continue; fi
    fail "${label}: source-form runtime reference '${ref}' does not resolve in ${dir}${srcroot:+ or ${srcroot}} — the package was not assembled from a post-publish (rewritten) artifact"
    bad=$((bad + 1))
  done < <(prepublish_refs "$dir")
  if [ "$bad" -eq 0 ] && [ "$total" -gt 0 ]; then
    pass "${label}: ${total} skill runtime reference(s) resolve under ${dir}"
  elif [ "$total" -eq 0 ]; then
    skip "${label}: 0 runtime references derived from the package's skills — the closure cannot be judged (skillRuntimeClosure patterns unreadable?)"
  fi
}


# ── the package's own shape: every declared skill present, resolved, with a SKILL.md ─────────────
# Positional: the ENTRY must exist under the package's skills/ dir. A symlink is fine (the policy is
# shared, not copied); the install step dereferences it. A package missing a declared skill is a
# FAILURE, never a skip — the declaration and the package disagree.
# `tracked=1` also judges PORTABILITY of mcp_config.json: the TRACKED declaration must not pin one
# machine's $HOME, while the INSTALLED copy is per-machine BY DESIGN (the `~` there is expanded on
# purpose — see the staging step).
judge_package() {
  local dir="$1" label="$2" tracked="${3:-0}" name entry missing=0
  if [ ! -s "${dir}/plugin.json" ]; then
    fail "${label}: ${dir}/plugin.json missing or empty (the package is not installable)"
    return
  fi
  if [ -s "${dir}/mcp_config.json" ]; then
    if grep -Eq '"quay"[[:space:]]*:' "${dir}/mcp_config.json"; then
      pass "${label}: mcp_config.json declares the quay server"
    else
      fail "${label}: mcp_config.json declares no quay server"
    fi
    if [ "$tracked" -eq 1 ] && grep -Eq '"(/home|/Users|/data|/tmp)/' "${dir}/mcp_config.json"; then
      fail "${label}: mcp_config.json pins a machine-absolute path — the tracked declaration must stay portable"
    fi
  else
    fail "${label}: mcp_config.json missing or empty"
  fi
  for name in "${PORTABLE_NAMES[@]}"; do
    entry="${dir}/skills/${name}"
    if [ -f "${entry}/SKILL.md" ]; then continue; fi
    fail "${label}: skill '${name}' is declared in hosts.json but absent from ${dir}/skills/ (no SKILL.md)"
    missing=$((missing + 1))
  done
  if [ "$missing" -eq 0 ] && [ "$DECLARED" -gt 0 ]; then
    pass "${label}: carries ${DECLARED}/${DECLARED} declared portable skills"
  fi
  judge_skill_references "$dir" "$label"
}

# ── the references/ files a skill BODY points at must travel with it ────────────────────────────
# A body that says "Read `references/x.md` when …" is a pointer; if the file did not travel with the
# package, the agent follows it into nothing. The set is DERIVED from the package's own bodies (no
# filename list here — a list would drift the moment a body gains a reference), and each entry is
# resolved relative to its OWN skill directory.
#
# Only skill-relative matches count: the pattern requires a NON-path character before `references/`,
# so prose like `docs/references/ownership.md` (a repo document, not a packaged reference) is not
# misread as a missing packaged file.
#
# Zero derived references ⇒ SKIP, never a pass: "no pointers exist" and "we could not read any"
# must not share an output (硬规则 3b). `-L` follows the package's own skill SYMLINKS — the source
# package shares plugin/skills by link.
judge_skill_references() {
  local dir="$1" label="$2" skill ref total=0 bad=0
  if [ ! -d "${dir}/skills" ]; then return 0; fi
  while IFS= read -r skill; do
    [ -n "$skill" ] || continue
    while IFS= read -r ref; do
      [ -n "$ref" ] || continue
      total=$((total + 1))
      [ -f "${skill}/${ref}" ] && continue
      fail "${label}: '${ref}' is referenced by $(basename "$skill")/SKILL.md but absent from ${dir} — the pointer leads to nothing"
      bad=$((bad + 1))
    done < <(grep -hoIE '(^|[^A-Za-z0-9._/-])references/([A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\.md' "${skill}/SKILL.md" 2>/dev/null \
               | sed -E 's#^.*(references/)#\1#' | sort -u)
  done < <(find -L "${dir}/skills" -maxdepth 2 -name SKILL.md -type f -exec dirname {} + 2>/dev/null)
  if [ "$bad" -eq 0 ] && [ "$total" -gt 0 ]; then
    pass "${label}: ${total} references/ file(s) named by the skill bodies resolve under ${dir}"
  elif [ "$total" -eq 0 ]; then
    # A NOTE, not a skip: the derivation itself succeeded and found no pointer — "this package
    # carries no references/ pointers" is a fact about the package (the check's predicate, "every
    # referenced file exists", is measured true over the empty set), not a reading we could not take.
    # Marking it not-evaluated would make every reference-free install exit 3.
    note "${label}: 0 references/ pointers in the skill bodies — nothing to resolve"
  fi
}

# ── the installed state (shared by install mode and --verify) ───────────────────────────────────
# THE PACKAGE MUST BE ABLE TO RUN ITS OWN CLI
# (tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout AC9 +
#  tasks/gap-start-drivers-installed-layout-cli-unresolvable).
# ⛔ This gate exists because it was green while /drivers was not: `--verify` returned PASS (12/12
# skills, MCP registered) on a host where `start-drivers` resolved to `argv0: quay` + ENOENT — every
# reading was about FILES, none about whether the documented command RUNS. The readout is
# `start-drivers --print-cli` (read-only, no drivers started); a state of `resolved` whose `entry`
# does not exist is a FAIL, which is precisely what the pre-fix gates could not say.
#
# APPLICABILITY IS DERIVED FROM THE PACKAGE, NOT ASSUMED: the command is judged only when the
# package's OWN skill bodies name its entrypoint (`published_refs`, the same derivation the runtime
# closure uses). A package that never points at `scripts/dist/start-drivers.js` makes no claim that
# /drivers runs, so demanding that file here would fail it for a file its own skills never promise —
# and "no claim" is a fact about the package (vacuously true), NOT an unreadable reading, so it is a
# `note` and must not turn every such install into NOT-EVALUATED (硬规则 3b, same rule as the
# reference-free case above).
START_DRIVERS_REL="scripts/dist/start-drivers.js"
judge_cli_startable() {
  local pkg="$1" label="$2"
  local entry="${pkg}/scripts/dist/start-drivers.js"
  if ! published_refs "$pkg" | grep -qxF "$START_DRIVERS_REL"; then
    note "${label}: the skill bodies name no ${START_DRIVERS_REL} — the CLI readout does not apply"
    return
  fi
  if [ ! -f "$entry" ]; then
    fail "${label}: no start-drivers bundle at ${entry} — /drivers cannot run at all"
    return
  fi
  local out rc state cli
  out="$(node "$entry" --print-cli --json --root "$pkg" 2>/dev/null)"; rc=$?
  state="$(printf '%s' "$out" | grep -o '"state"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"\([^"]*\)"$/\1/')"
  cli="$(printf '%s' "$out" | grep -o '"entry"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/^"entry"[[:space:]]*:[[:space:]]*"//; s/"$//')"
  if [ "$rc" -eq 0 ] && [ "$state" = "resolved" ] && [ -n "$cli" ] && [ -f "$cli" ]; then
    pass "${label}: start-drivers --print-cli resolves to a file that EXISTS (${cli})"
  elif [ "$rc" -eq 3 ]; then
    # not-evaluated is its own value: no rung resolved on this host, which is what "quay is not
    # installed" looks like — ⛔ not laundered into either a pass or a plain failure (硬规则 3b).
    skip "${label}: start-drivers --print-cli resolved NO rung on this host (state=${state:-unreadable}) — install the CLI (codex-mcp-sync.sh --install-only) or the plugin package"
  else
    fail "${label}: start-drivers --print-cli did not resolve to an existing file (exit ${rc}, state=${state:-unreadable}, entry=${cli:-<none>}) — /drivers would ENOENT"
  fi
}

judge_install() {
  if [ ! -d "$INSTALLED_DIR" ]; then
    fail "installed package absent: ${INSTALLED_DIR} (agy plugin install has not run here)"
    return 1
  fi
  pass "installed package present: ${INSTALLED_DIR}"
  judge_package "$INSTALLED_DIR" "installed"
  # The installed package must resolve its OWN skill runtime files: no source root is passed, so a
  # bundle that lives only in the stable CLI/MCP dist is a NAMED failure here (DoD).
  judge_runtime_closure "$INSTALLED_DIR" "installed" ""
  # …and "the files are there" is not "the command runs" — the assertion the pre-fix gates lacked.
  judge_cli_startable "$INSTALLED_DIR" "installed"
  if [ -n "$AGY_CMD" ]; then
    local validate_json validate_skills validate_mcp
    validate_json="$("$AGY" plugin validate --strict --json "$INSTALLED_DIR" 2>/dev/null)"
    if [ $? -eq 0 ]; then
      pass "agy plugin validate --strict on the INSTALLED package exited 0"
    else
      fail "agy plugin validate --strict on the installed package failed"
    fi
    validate_skills="$(printf '%s' "$validate_json" | grep -o '"skills"[[:space:]]*:[[:space:]]*[0-9]*' | head -1 | grep -o '[0-9]*$')"
    validate_mcp="$(printf '%s' "$validate_json" | grep -o '"mcpServers"[[:space:]]*:[[:space:]]*[0-9]*' | head -1 | grep -o '[0-9]*$')"
    if [ "${validate_skills:-0}" -eq "$DECLARED" ] && [ "$DECLARED" -gt 0 ]; then
      pass "the validator's own tally on the installed package: skills=${validate_skills} == declared ${DECLARED}"
    else
      fail "the installed package's validator tally is skills=${validate_skills:-unreadable}, declared ${DECLARED}"
    fi
    if [ "${validate_mcp:-0}" -ge 1 ]; then
      pass "the installed package carries ${validate_mcp} MCP server(s)"
    else
      fail "the installed package carries no MCP server (mcpServers=${validate_mcp:-unreadable})"
    fi
    if "$AGY" plugin list --json 2>/dev/null | grep -Eq '"name"[[:space:]]*:[[:space:]]*"'${PLUGIN_NAME}'"'; then
      pass "agy plugin list reports the '${PLUGIN_NAME}' plugin (the loader sees it, not just the disk)"
    else
      fail "agy plugin list does not report '${PLUGIN_NAME}' — an installed directory the loader ignores is not an install"
    fi
    if [ "$DO_REGISTER" -eq 1 ]; then
      if "$AGY" mcp list 2>/dev/null | grep -Eq "^${PLUGIN_NAME}[[:space:]]"; then
        pass "user-level MCP server '${PLUGIN_NAME}' is registered (spawned with the SESSION cwd)"
      else
        fail "user-level MCP server '${PLUGIN_NAME}' is not registered (agy mcp list has no ${PLUGIN_NAME} row)"
      fi
    else
      skip "--no-register: the user-level MCP registration was not judged"
    fi
  else
    skip "agy not found at '${AGY}' — the validator/plugin-list/mcp-list readings could not be taken"
  fi
  return 0
}

# ── --uninstall: teardown, nothing else ─────────────────────────────────────────────────────────
# ⚠️ The user-level MCP registration is NOT removed by default. It may PRE-EXIST the plugin install
# (measured on this machine 2026-12-07: an `--uninstall` that also ran `agy mcp remove` deleted a
# registration the operator had made before, and `agy mcp list` went from one `quay` row to none —
# a teardown silently removing state it never created). `--unregister` is the explicit opt-in.
if [ "$DO_UNINSTALL" -eq 1 ]; then
  if [ -z "$AGY_CMD" ]; then
    skip "agy not found at '${AGY}' — cannot uninstall"
    printf '=== RESULT: NOT-EVALUATED ===\n'
    exit 3
  fi
  if "$AGY" plugin uninstall "$PLUGIN_NAME" >/dev/null 2>&1; then
    pass "uninstalled the '${PLUGIN_NAME}' plugin"
  else
    note "agy plugin uninstall ${PLUGIN_NAME} reported nothing to remove"
  fi
  if [ "$DO_UNREGISTER" -eq 1 ]; then
    "$AGY" mcp remove "$PLUGIN_NAME" >/dev/null 2>&1 || true
    note "removed the user-level '${PLUGIN_NAME}' MCP registration (--unregister)"
  else
    note "left the user-level MCP registration alone (it may pre-exist; pass --unregister to remove it)"
  fi
  printf '=== RESULT: PASS (teardown) ===\n'
  exit 0
fi

# ── --dry-run: the plan, and WRITE NOTHING ──────────────────────────────────────────────────────
if [ "$MODE" = "dry-run" ]; then
  echo "=== agy-plugin-install --dry-run (package: ${PACKAGE}) ==="
  judge_package "$PACKAGE" "source" 1
  judge_runtime_closure "$PACKAGE" "source" "$(dirname "$PACKAGE")"
  echo "--- steps that WOULD run (nothing below is executed in --dry-run) ---"
  echo "  1. agy plugin validate --strict --json ${PACKAGE}"
  echo "  2. stage: cp -RL ${PACKAGE}/. <tmp>/ ; expand ~/.local/share/quay/ -> ${HOME}/.local/share/quay/ in the STAGED mcp_config.json only"
  echo "  2b. carry the DERIVED skill runtime closure (patterns from ${HOSTS_FILE} skillRuntimeClosure) from $(dirname "$PACKAGE") into the staged package"
  echo "  3. agy plugin install <tmp>"
  if [ "$DO_REGISTER" -eq 1 ]; then
    echo "  4. register the user-level server: read 'agy mcp list', then 'agy mcp add ${PLUGIN_NAME} node ${STABLE_DIST} mcp' only if absent"
  else
    echo "  4. (--no-register) the user-level registration is SKIPPED"
  fi
  if [ -n "$DIST_ROOT" ]; then echo "  dist: refresh the stable dist from ${DIST_ROOT} (bash plugin/scripts/codex-mcp-sync.sh --install-only --dist-root ${DIST_ROOT})"; fi
  echo "  writes: ${INSTALLED_DIR} (plugin) and ${HOME}/.gemini/config/mcp_config.json (user-level server) — NONE in --dry-run"
  if [ -n "$AGY_CMD" ]; then
    note "installed now: $("$AGY" plugin list 2>/dev/null | tr '\n' ' ' | sed 's/  */ /g' | head -c 200)"
    note "user-level MCP now: $("$AGY" mcp list 2>/dev/null | tail -n +2 | tr '\n' ' ' | sed 's/  */ /g' | head -c 200)"
  else
    note "agy not found at '${AGY}' — the CURRENT state is unread; the plan above is derived from the package + declaration only"
  fi
  # --dry-run judges ONLY the package-vs-declaration agreement (it installs nothing, so there is no
  # installed state to read). The reads above are pure reads; no staging dir, install, or mcp add ran.
  if [ "${#FAILURES[@]}" -gt 0 ]; then
    for f in "${FAILURES[@]}"; do printf 'FAILED: %s\n' "$f"; done
    printf '=== RESULT: FAIL (the package does not match the declaration) ===\n'
    exit 1
  fi
  if [ "${#NOT_EVALUATED[@]}" -gt 0 ]; then
    for s in "${NOT_EVALUATED[@]}"; do printf 'NOT-EVALUATED: %s\n' "$s"; done
    printf '=== RESULT: NOT-EVALUATED (the declaration or client could not be read) ===\n'
    exit 3
  fi
  printf '=== RESULT: PASS (dry-run: %d declared skills would be installed; nothing written) ===\n' "$DECLARED"
  exit 0
fi

# ── install (default) ───────────────────────────────────────────────────────────────────────────
STAGE_DIR=""
cleanup() { if [ -n "$STAGE_DIR" ]; then rm -rf "$STAGE_DIR" || true; fi; }
trap cleanup EXIT

if [ "$MODE" = "install" ]; then
  echo "=== agy-plugin-install (package: ${PACKAGE}) ==="
  if [ -z "$AGY_CMD" ]; then
    skip "agy not found at '${AGY}' — cannot install"
    printf '=== RESULT: NOT-EVALUATED (agy missing) ===\n'
    exit 3
  fi
  judge_package "$PACKAGE" "source" 1
  judge_runtime_closure "$PACKAGE" "source" "$(dirname "$PACKAGE")"
  # A source package that is missing a declared skill must not be installed at all: the install
  # would "succeed" and the missing skill would only surface when a session tried to use it.
  if [ "${#FAILURES[@]}" -gt 0 ]; then
    printf '=== RESULT: FAIL (the source package does not match the declaration; nothing installed) ===\n'
    exit 1
  fi
  VALIDATE_JSON="$("$AGY" plugin validate --strict --json "$PACKAGE" 2>/dev/null)"
  if [ $? -eq 0 ]; then
    pass "agy plugin validate --strict on the source package exited 0"
  else
    fail "agy plugin validate --strict on the source package failed: $(printf '%s' "$VALIDATE_JSON" | tr '\n' ' ' | head -c 300)"
  fi

  if [ -n "$DIST_ROOT" ]; then
    if bash "${SCRIPT_DIR}/codex-mcp-sync.sh" --install-only --dist-root "$DIST_ROOT" >/dev/null 2>&1; then
      pass "refreshed the stable dist from ${DIST_ROOT} (agy-plugin-install never ships the dev checkout's dist when --dist-root is given)"
    else
      skip "could not refresh the stable dist from ${DIST_ROOT} — the user-level registration may spawn an older dist"
    fi
  fi

  STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/agy-plugin-stage-XXXXXX")"
  if cp -RL "${PACKAGE}/." "${STAGE_DIR}/" 2>/dev/null; then
    pass "staged with every skill symlink DEREFERENCED (agy install refuses an escaping symlink)"
  else
    fail "could not stage ${PACKAGE} into ${STAGE_DIR}"
  fi
  sed -i "s#\"~/.local/share/quay/#\"${HOME}/.local/share/quay/#g" "${STAGE_DIR}/mcp_config.json"
  if grep -q "\"${HOME}/.local/share/quay/" "${STAGE_DIR}/mcp_config.json"; then
    pass "expanded the stable-dist path in the INSTALLED copy only (the tracked file stays portable)"
  else
    fail "could not expand the stable-dist path in the staged MCP config"
  fi
  # ── carry the DERIVED runtime closure into the installed package ─────────────────────────────
  # The staged skill bodies name plugin-root-relative runtime files; copy each from the package's
  # sibling root (the artifact root in a publish) so the INSTALLED package resolves its
  # OWN scripts. ⛔ The stable CLI/MCP dist is a DIFFERENT install surface and is never consulted
  # here (DoD: it must not become an agy plugin root).
  CLOSURE_SRC="$(cd "$(dirname "$PACKAGE")" && pwd -P)"
  _closure_copied=0
  while IFS= read -r _ref; do
    [ -n "$_ref" ] || continue
    if [ -f "${CLOSURE_SRC}/${_ref}" ]; then
      mkdir -p "${STAGE_DIR}/$(dirname "$_ref")"
      if cp "${CLOSURE_SRC}/${_ref}" "${STAGE_DIR}/${_ref}"; then _closure_copied=$((_closure_copied + 1)); fi
    fi
  done < <(published_refs "$STAGE_DIR")
  if [ "$_closure_copied" -gt 0 ]; then
    pass "carried ${_closure_copied} derived skill runtime file(s) from ${CLOSURE_SRC} into the installed package"
  fi
  judge_runtime_closure "$STAGE_DIR" "staged" ""
  INSTALL_OUT="$("$AGY" plugin install "$STAGE_DIR" 2>&1)"
  if [ $? -eq 0 ]; then
    pass "agy plugin install succeeded: $(printf '%s' "$INSTALL_OUT" | tr '\n' ' ' | sed 's/  */ /g' | head -c 300)"
  else
    fail "agy plugin install failed: $(printf '%s' "$INSTALL_OUT" | head -c 400)"
  fi
  # MEASURED TRAP (agy 1.5.22/1.5.25): the installer reads mcp_config.json as STRICT JSON while the
  # validator tolerates comments — a commented declaration passes validate and is silently dropped
  # by install (skill installed, server not, exit code still 0). The report must name the server.
  if printf '%s' "$INSTALL_OUT" | grep -qi 'mcpServers'; then
    pass "the install report confirms the MCP server was packaged (not silently skipped)"
  else
    fail "agy plugin install packaged no MCP server — most likely mcp_config.json is not STRICT JSON"
  fi
fi

# ── the user-level registration (install mode only; --verify judges it) ─────────────────────────
if [ "$MODE" = "install" ] && [ "$DO_REGISTER" -eq 1 ]; then
  if "$AGY" mcp list 2>/dev/null | grep -Eq "^${PLUGIN_NAME}[[:space:]]"; then
    pass "user-level MCP server '${PLUGIN_NAME}' was ALREADY registered (idempotent: no duplicate add)"
  elif [ ! -s "$STABLE_DIST" ]; then
    skip "no stable dist at ${STABLE_DIST} — the user-level registration needs a runnable path; run: bash plugin/scripts/codex-mcp-sync.sh --install-only${DIST_ROOT:+ --dist-root $DIST_ROOT}"
  else
    ADD_OUT="$("$AGY" mcp add "$PLUGIN_NAME" node "$STABLE_DIST" mcp 2>&1)"
    if [ $? -eq 0 ]; then
      pass "registered the user-level MCP server: $(printf '%s' "$ADD_OUT" | head -c 200)"
    else
      fail "agy mcp add failed: $(printf '%s' "$ADD_OUT" | head -c 300)"
    fi
  fi
fi

# ── the judgement (both install and --verify end here) ─────────────────────────────────────────
judge_install

echo "--- readings ---"
note "declared: ${DECLARED}; package: ${PACKAGE}; installed: ${INSTALLED_DIR}"
if [ -n "$AGY_CMD" ]; then
  note "agy $(printf '%s' "$("$AGY" --version 2>/dev/null | head -1)") | plugin list: $(printf '%s' "$("$AGY" plugin list 2>/dev/null | tail -n +2 | tr '\n' ' ' | sed 's/  */ /g' | head -c 200)")"
fi
if [ "${#FAILURES[@]}" -gt 0 ]; then
  for f in "${FAILURES[@]}"; do printf 'FAILED: %s\n' "$f"; done
  printf '=== RESULT: FAIL (%d failed reading(s)) ===\n' "${#FAILURES[@]}"
  exit 1
fi
if [ "${#NOT_EVALUATED[@]}" -gt 0 ]; then
  for s in "${NOT_EVALUATED[@]}"; do printf 'NOT-EVALUATED: %s\n' "$s"; done
  printf '=== RESULT: NOT-EVALUATED (%d unread item(s); nothing failed) ===\n' "${#NOT_EVALUATED[@]}"
  exit 3
fi
printf '=== RESULT: PASS (%d/%d declared skills installed, MCP server registered) ===\n' "$DECLARED" "$DECLARED"
exit 0
