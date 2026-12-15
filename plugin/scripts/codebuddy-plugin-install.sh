#!/usr/bin/env bash
# codebuddy-plugin-install.sh — the REPEATABLE install / verify entry for quay's CodeBuddy package.
# (task gap-codebuddy-skill-package-parity, AC4. Declaration: plugin/hosts.json hosts.codebuddy —
#  {set:"portable", delivery:"package", packageRoot:"skills"}; human ruling 2026-12-15, option C.)
#
# ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────────────
# Until 2026-12-15 CodeBuddy was an MCP-ONLY host and there was no package to install. Phase 1
# (docs/evidence/codebuddy-skill-delivery-measurement.json) measured that the HOST'S OWN package
# installer is the delivery path that works and, just as importantly, that two plausible-looking
# proxies do not:
#   · `codebuddy plugin validate` exits 0 / `valid:true` even when the manifest names a skill
#     directory that does not exist (M1 negative control) — a green validator is NOT delivery;
#   · `codebuddy plugin install <dir>` printed `✘ Failed to install plugin(s): Marketplace
#     'undefined' is not ready` and STILL EXITED 0 (re-measured 2026-12-16 on 2.191.2) — an exit
#     code is not a reading either.
# So this script judges the INSTALLED TREE and the host's own `plugin list`, never an exit status.
#
# ── WHAT IT DOES ────────────────────────────────────────────────────────────────────────────
#   install (default)
#     1. `codebuddy plugin validate <package>` — recorded as a reading, never as the verdict;
#     2. `codebuddy-plugin-package.ts verify` — the package's declared-vs-present set, its derived
#        runtime closure and its `references/` pointer closure (the TS builder is the only place
#        those patterns are compiled; ⛔ this shell adds no regex — 硬规则 5b);
#     3. `codebuddy-plugin-package.ts build --out <stage>` — a SELF-CONTAINED copy (symlinks
#        dereferenced: the package's skills entries are symlinks to plugin/skills, the agy layout);
#     4. `codebuddy plugin add -s user --yes <stage>` — the local-package entry of `install`
#        (measured 2026-12-15, M2; `plugin install` itself is the broken form above);
#     5. `--verify`'s readings (below), then the MCP half via the existing installer.
#   --verify  judge an EXISTING install: `plugin list` carries quay enabled, the install tree under
#             <config dir>/plugins/cache/<marketplace>/quay/<version>/skills/ carries all 12
#             declared skills, and the package's own verify is green. Missing CLI ⇒ exit 3.
#   --dry-run print the declared set and every command that WOULD run; write nothing.
#
# ── THREE-VALUED, NEVER BOOLEAN (硬规则 3b) ───────────────────────────────────────────────────
# Exit 0 = every reading passed · 1 = a reading disagrees · 2 = usage · 3 = not evaluated (the
# CodeBuddy CLI is absent, or a reading could not be taken). A missing CLI is never a pass and
# never a defect of the package.
#
# Usage: bash plugin/scripts/codebuddy-plugin-install.sh [--dry-run|--verify]
#          [--package <dir>] [--root <dir>] [--codebuddy <path>]
#          [--config-dir <dir>] [--home <dir>] [--timeout <seconds>] [--json]
#   --package <dir>   the SOURCE package to install/judge (default: <root>/plugin/codebuddy)
#   --root <dir>      repo root (default: this script's repo)
#   --codebuddy <p>   the CodeBuddy binary (default: $CODEBUDDY_BIN or `codebuddy` on PATH)
#   --config-dir <d>  the config dir (default: $CODEBUDDY_CONFIG_DIR or <home>/.codebuddy). The
#                     install TREE is read from here — point it at a throwaway dir to measure
#                     without touching the operator's real install.
#   --home <dir>      HOME for the host CLI (default: $HOME)
#   --timeout <s>     per CLI call (default: 180)
#   --mcp             ALSO register the user-level MCP server (codebuddy-mcp-install.sh). Off by
#                     default: the MCP registration has its own repeatable entry point, and folding
#                     two writes into one command hides which of them failed.
# Exit: 0 pass · 1 fail · 2 usage · 3 not evaluated

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  echo "usage: bash $(basename "$0") [--dry-run|--verify] [--package <dir>] [--root <dir>]"
  echo "         [--codebuddy <path>] [--config-dir <dir>] [--home <dir>] [--timeout <s>] [--json] [--mcp]"
  echo "Exit: 0 pass / 1 fail / 2 usage / 3 not evaluated"
  exit 0
fi
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd -P)"
. "${SCRIPT_DIR}/gate-script-lib.sh"

MODE="install"
PACKAGE=""
ROOT=""
CODEBUDDY="${CODEBUDDY_BIN:-codebuddy}"
CONFIG_DIR="${CODEBUDDY_CONFIG_DIR:-}"
TARGET_HOME="${HOME}"
TIMEOUT_SEC=180
AS_JSON=0
DO_MCP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) MODE="dry-run"; shift ;;
    --verify) MODE="verify"; shift ;;
    --package) PACKAGE="$2"; shift 2 ;;
    --root) ROOT="$2"; shift 2 ;;
    --codebuddy) CODEBUDDY="$2"; shift 2 ;;
    --config-dir) CONFIG_DIR="$2"; shift 2 ;;
    --home) TARGET_HOME="$2"; shift 2 ;;
    --timeout) TIMEOUT_SEC="$2"; shift 2 ;;
    --json) AS_JSON=1; shift ;;
    --mcp) DO_MCP=1; shift ;;
    *) echo "codebuddy-plugin-install: unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$ROOT" ] || ROOT="$REPO_ROOT"
[ -n "$PACKAGE" ] || PACKAGE="${ROOT}/plugin/codebuddy"
[ -n "$CONFIG_DIR" ] || CONFIG_DIR="${TARGET_HOME}/.codebuddy"
HOSTS_FILE="$(dirname "$PACKAGE")/hosts.json"
[ -f "$HOSTS_FILE" ] || HOSTS_FILE="${ROOT}/plugin/hosts.json"
BUILDER="${SCRIPT_DIR}/codebuddy-plugin-package.ts"
PLUGIN_NAME="quay"

FAILURES=()
NOT_EVALUATED=()
pass() { printf 'PASS: %s\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*"; FAILURES+=("$*"); }
skip() { printf 'SKIP: %s\n' "$*"; NOT_EVALUATED+=("$*"); }
note() { printf 'note: %s\n' "$*"; }

finish() {
  local exit_code=0 reason="passed"
  if [ "${#FAILURES[@]}" -gt 0 ]; then exit_code=1; reason="failed"
  elif [ "${#NOT_EVALUATED[@]}" -gt 0 ]; then exit_code=3; reason="not-evaluated"; fi
  if [ "$AS_JSON" -eq 1 ]; then
    printf '{"tool":"codebuddy-plugin-install","mode":"%s","package":"%s","configDir":"%s","verdict":"%s","exit":%d,"failures":%d,"notEvaluated":%d}\n' \
      "$MODE" "$PACKAGE" "$CONFIG_DIR" "$reason" "$exit_code" "${#FAILURES[@]}" "${#NOT_EVALUATED[@]}"
  fi
  printf '\n=== RESULT: %s (exit %d) ===\n' "$(printf '%s' "$reason" | tr '[:lower:]-' '[:upper:] ')" "$exit_code"
  exit "$exit_code"
}

# ── the declared portable set (plugin/hosts.json is the ONE declaration; this consumes it) ──────
DECLARED=()
while IFS= read -r _skill; do
  [ -n "$_skill" ] && DECLARED+=("$_skill")
done < <(hosts_declared_portable_skills "$HOSTS_FILE")
if [ "${#DECLARED[@]}" -eq 0 ]; then
  skip "the declaration at ${HOSTS_FILE} names no portable skill — nothing can be judged (a zero-length set is not a pass)"
  finish
fi
note "declared portable skills (${#DECLARED[@]}): ${DECLARED[*]}"

# ── mode: dry-run — print, write nothing ────────────────────────────────────────────────────────
if [ "$MODE" = "dry-run" ]; then
  STAGE="${TMPDIR:-/tmp}/codebuddy-quay-package-dryrun"
  echo "would run: node --experimental-strip-types ${BUILDER} verify --package ${PACKAGE} --hosts ${HOSTS_FILE}"
  echo "would run: node --experimental-strip-types ${BUILDER} build --out ${STAGE} --hosts ${HOSTS_FILE}"
  echo "would run: ${CODEBUDDY} plugin validate ${PACKAGE}"
  echo "would run: ${CODEBUDDY} plugin add -s user --yes ${STAGE}   (HOME=${TARGET_HOME} CODEBUDDY_CONFIG_DIR=${CONFIG_DIR})"
  echo "would run: ${CODEBUDDY} plugin list"
  echo "would read: ${CONFIG_DIR}/plugins/cache/*/quay/*/skills/<name>/SKILL.md  (expect ${#DECLARED[@]}/${#DECLARED[@]})"
  [ "$DO_MCP" -eq 1 ] && echo "would run: bash ${SCRIPT_DIR}/codebuddy-mcp-install.sh --config-dir ${CONFIG_DIR} --home ${TARGET_HOME}"
  note "--dry-run wrote nothing (no staging dir, no install, no MCP registration)"
  finish
fi

# ── the package's own judgement (the TS builder owns every pattern and every list) ──────────────
run_builder() {
  node --no-warnings --experimental-strip-types "${BUILDER}" "$@" --root "$ROOT" --hosts "$HOSTS_FILE" 2>&1
}

if [ ! -f "$BUILDER" ]; then
  skip "the package builder ${BUILDER} is absent — the package cannot be judged (an absent instrument is not a green package)"
  finish
fi

verify_source_package() {
  local out rc
  out="$(run_builder verify --package "$PACKAGE")"; rc=$?
  if [ "$rc" -eq 0 ]; then
    pass "source package verify: $(printf '%s' "$out" | grep -c '^  PASS') check(s) passed ($(printf '%s' "$out" | sed -n 's/^  PASS *package.skillsDelivered: \(.*\)$/\1/p'))"
  elif [ "$rc" -eq 3 ]; then
    skip "source package verify returned NOT-EVALUATED (exit 3): $(printf '%s' "$out" | grep -E 'NOT-EVALUATED' | head -2 | tr '\n' ' ')"
  else
    fail "source package verify FAILED: $(printf '%s' "$out" | grep -E '^  FAIL' | head -3 | tr '\n' ' ')"
  fi
}

CLI_PATH="$(command -v "$CODEBUDDY" 2>/dev/null || true)"
CLI_VERSION=""
if [ -n "$CLI_PATH" ]; then
  CLI_VERSION="$("$CODEBUDDY" --version 2>/dev/null | head -1 | tr -d '[:space:]')"
fi
if [ -z "$CLI_PATH" ]; then
  : # handled after the function definitions below — the tree reading does not need the CLI
fi
note "codebuddy: ${CLI_PATH:-<absent>} (version ${CLI_VERSION:-unknown}), config dir: ${CONFIG_DIR}"
# EVERY host CLI call runs with the SAME HOME / CODEBUDDY_CONFIG_DIR the install wrote into —
# a `plugin list` that reads the operator's real config while the install went to a throwaway dir
# reports "No plugins installed" about a DIFFERENT directory (measured 2026-12-16: the install tree
# arm said 12/12 while the list arm said 0/1, both true about different roots).
run_cli() {
  HOME="$TARGET_HOME" CODEBUDDY_CONFIG_DIR="$CONFIG_DIR" "$CODEBUDDY" "$@"
}

# ── mode: verify — the host's own readings ─────────────────────────────────────────────────────
# The install tree the host actually carries, under the ENABLED cache (the same package also lands
# under plugins/package-sources/, so counting every SKILL.md under plugins/ would double-count).
installed_skills() {
  find "${CONFIG_DIR}/plugins/cache" -path "*/${PLUGIN_NAME}/*/skills/*/SKILL.md" -type f 2>/dev/null
}

verify_install() {
  local node_count=0

  # 1. the host's own list — an entry that exists but is DISABLED is not delivery.
  local list_out
  if [ -z "$CLI_PATH" ]; then
    skip "codebuddy plugin list: the CLI is absent — the host's own list reading could not be taken"
  else
  list_out="$(run_cli plugin list 2>&1)"; local list_rc=$?
  if [ "$list_rc" -ne 0 ]; then
    skip "codebuddy plugin list exited ${list_rc}: $(printf '%s' "$list_out" | head -1)"
  elif printf '%s' "$list_out" | grep -q "${PLUGIN_NAME}@"; then
    if printf '%s' "$list_out" | grep -A3 "${PLUGIN_NAME}@" | grep -qi 'Status: enabled'; then
      pass "codebuddy plugin list carries ${PLUGIN_NAME} as enabled ($(printf '%s' "$list_out" | grep "${PLUGIN_NAME}@" | head -1 | tr -d ' '))"
    else
      fail "codebuddy plugin list carries ${PLUGIN_NAME} but NOT enabled — an installed-but-disabled plugin delivers no skill"
    fi
  else
    fail "codebuddy plugin list carries no ${PLUGIN_NAME}@ row (list: $(printf '%s' "$list_out" | tr '\n' ' ' | cut -c1-160))"
  fi
  fi

  # 2. the INSTALL TREE, per declared name — the reading the validator cannot give (M1 negative
  #    control). A name that did not land is named, never folded into a count.
  #    ⛔ An ABSENT cache directory is `not-evaluated`, not `0/12 delivered`: "there is no install to
  #    read" and "an install is missing eleven skills" are different facts (硬规则 3b), and only the
  #    second is a defect of the package. A PRESENT tree that lacks a declared skill is a FAIL.
  if [ ! -d "${CONFIG_DIR}/plugins/cache" ]; then
    skip "install tree: ${CONFIG_DIR}/plugins/cache does not exist — there is no install to read (⛔ an absent tree is not 0/${#DECLARED[@]} delivered)"
  else
  local missing=()
  local tree_file
  local _name
  for _name in "${DECLARED[@]}"; do
    tree_file="$(installed_skills | grep -m1 "/skills/${_name}/SKILL.md\$" || true)"
    if [ -n "$tree_file" ]; then node_count=$((node_count + 1)); else missing+=("$_name"); fi
  done
  if [ "$node_count" -eq "${#DECLARED[@]}" ]; then
    pass "install tree: ${#DECLARED[@]}/${#DECLARED[@]} declared skills carry skills/<name>/SKILL.md under ${CONFIG_DIR}/plugins/cache"
  else
    fail "install tree: ${node_count}/${#DECLARED[@]} declared skills present — MISSING: ${missing[*]}"
  fi
  fi

  # 3. the package this tree came from must still pass its own verify (a green install of a broken
  #    package is the "reported, but nothing measured" shape this repo keeps deleting).
  verify_source_package
}

# ── mode: install ──────────────────────────────────────────────────────────────────────────────
stage_and_install() {
  local validate_out validate_rc
  validate_out="$(run_cli plugin validate "$PACKAGE" 2>&1)"; validate_rc=$?
  # Recorded, NOT judged: measured 2026-12-15 (M1), `plugin validate` accepts a manifest naming a
  # nonexistent skill directory. It is reported so a real validator error is visible, and it is
  # never allowed to stand in for the install-tree reading below.
  if [ "$validate_rc" -eq 0 ]; then
    note "plugin validate: exit 0, $(printf '%s' "$validate_out" | grep -E '"valid"' | head -1 | tr -d ' ') (⛔ not a delivery reading — M1 negative control)"
  else
    note "plugin validate: exit ${validate_rc}: $(printf '%s' "$validate_out" | tr '\n' ' ' | cut -c1-200) (recorded, not the verdict)"
  fi

  verify_source_package

  local stage
  stage="$(mktemp -d "${TMPDIR:-/tmp}/codebuddy-quay-package-XXXXXX")" || {
    skip "could not create a staging directory under ${TMPDIR:-/tmp}"
    return
  }
  local build_out build_rc
  build_out="$(run_builder build --out "$stage")"; build_rc=$?
  if [ "$build_rc" -ne 0 ]; then
    fail "the package builder could not assemble a self-contained package: $(printf '%s' "$build_out" | grep -E '^  FAIL|error' | head -3 | tr '\n' ' ')"
    rm -rf "$stage"
    return
  fi
  note "staged $(printf '%s' "$build_out" | sed -n 's/^  built \(.*\)$/\1/p') at ${stage}"

  local add_out add_rc
  # ⛔ Exit status is NOT the reading: `plugin install` printed a failure and exited 0 (re-measured
  # 2026-12-16). `plugin add -s user --yes` is the local-package entry Phase 1 measured (M2).
  add_out="$(run_cli plugin add -s user --yes "$stage" 2>&1)"; add_rc=$?
  if printf '%s' "$add_out" | grep -qiE 'failed to install|✘'; then
    fail "codebuddy plugin add reported a failure (exit ${add_rc}): $(printf '%s' "$add_out" | tr '\n' ' ' | cut -c1-240)"
  elif [ "$add_rc" -ne 0 ]; then
    fail "codebuddy plugin add exited ${add_rc}: $(printf '%s' "$add_out" | tr '\n' ' ' | cut -c1-240)"
  else
    pass "codebuddy plugin add -s user: $(printf '%s' "$add_out" | grep -E 'Installed' | head -1 | sed 's/^[[:space:]]*//')"
  fi
  rm -rf "$stage"

  if [ "$DO_MCP" -eq 1 ]; then
    local mcp_rc
    bash "${SCRIPT_DIR}/codebuddy-mcp-install.sh" --config-dir "$CONFIG_DIR" --home "$TARGET_HOME" >/dev/null 2>&1; mcp_rc=$?
    if [ "$mcp_rc" -eq 0 ]; then pass "MCP half: codebuddy-mcp-install.sh exit 0"
    elif [ "$mcp_rc" -eq 3 ]; then skip "MCP half: codebuddy-mcp-install.sh NOT-EVALUATED (exit 3)"
    else fail "MCP half: codebuddy-mcp-install.sh exit ${mcp_rc}"; fi
  fi

  verify_install
}

# ── no host CLI ⇒ the host's own readings cannot be taken ──────────────────────────────────────
# ⛔ Checked HERE, after the function definitions (bash resolves `verify_install` at CALL time, but
# the block used to sit above them and died with `verify_install: command not found`). The
# INSTALL-TREE reading does NOT need the CLI — it is a filesystem reading of the directory the host
# writes into — so it is still taken: "the host binary is absent" and "the installed tree is
# incomplete" are different facts, and folding the second into the first would hide it.
if [ -z "$CLI_PATH" ]; then
  skip "the CodeBuddy CLI (${CODEBUDDY}) is not on PATH — the host's own list reading cannot be taken (⛔ an absent host is never a pass)"
  if [ "$MODE" = "verify" ]; then verify_install; else verify_source_package; fi
  finish
fi

case "$MODE" in
  verify) verify_install ;;
  install) stage_and_install ;;
  *) echo "codebuddy-plugin-install: unknown mode ${MODE}" >&2; exit 2 ;;
esac
finish