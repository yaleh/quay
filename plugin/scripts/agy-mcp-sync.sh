#!/usr/bin/env bash
# agy-mcp-sync.sh — the SINGLE-SWITCH dev dogfood channel for agy's USER-level quay MCP server
# (tasks/gap-agy-dev-dogfood-mcp-channel; measurement recorded in AGENTS.md).
#
# WHY A SWITCH AND NOT A SECOND CO-EXISTING CHANNEL (measured 2026-12-10 on agy 1.5.27, a temp
# HOME, the real binary — see AGENTS.md "agy dev channel: the 2026-12-10 measurement"):
#   · Two user-level MCP SERVERS coexist safely: `call_mcp_tool` dispatches on `{ServerName,
#     ToolName}`, and agy writes a per-server tool cache, so `quay` and `quay-dev` never shadow
#     each other's tools.
#   · Two PLUGINS with the same 12 skill names do NOT shadow — same-named skills whose bodies
#     differ surface as TWO slash commands with the SAME name (measured: `drivers` twice, one
#     carrying a marker only the dev copy had). Nothing disambiguates them.
#   ⇒ the RELEASE registration is never left enabled next to the dev one. Exactly ONE quay server
#     is active at a time, and this script is the only thing that changes which.
#
# WHAT IT TOUCHES: the user-level MCP registry only (`~/.gemini/config/mcp_config.json`), through
# agy's own verbs (`mcp add|remove|enable|disable|list`). Switching to dev REMOVES the release row
# (see the measurement note in the --dev branch: a `disabled: true` row still spawns on 1.5.27) and
# switching back RESTORES the pre-dev file byte-for-byte from the snapshot this script took, so the
# release registration's command/args are never rewritten by hand. It never installs, enables or
# disables a PLUGIN — skill delivery is `agy-plugin-install.sh`'s job.
#
# Usage: bash plugin/scripts/agy-mcp-sync.sh [--status | --dev | --release]
#        [--home <dir>] [--dist <quay.js>] [--agy <path>] [--stable-dist <quay.js>]
#   (no mode)          same as --status
#   --status           read the CURRENT channel and print the readings; writes nothing.
#                      0 = exactly one quay server active · 1 = more than one active (the hazard
#                      this script exists to prevent) · 3 = no registration / unreadable
#   --dev              switch to the dev channel: snapshot the pre-dev file, upsert
#                      `quay-dev -> <dev dist> mcp`, REMOVE the `quay` row (a disabled row still
#                      spawns — measured 1.5.27). Idempotent (a second --dev keeps the ORIGINAL
#                      snapshot — it is never overwritten with a dev state).
#   --release          switch back: restore the snapshot byte-for-byte (verified by sha256), or,
#                      when no snapshot exists, remove `quay-dev` and re-add `quay` at the stable
#                      dist. Refuses
#                      (exit 1) to restore over a registry that no longer carries `quay-dev` —
#                      that is an operator edit, and clobbering it silently is the defect.
#   --home <dir>       HOME to read/write (default: $HOME). The registry path mirrors
#                      plugin/hosts.json `hosts.agy.mcp.config`.
#   --dist <quay.js>   the dev build the dev channel spawns (default: this repo's vendored build
#                      `plugin/vendor/quay/dist/quay.js`, i.e. the same artifact the Claude/Codex
#                      dev channels run). A missing/non-node-runnable file ⇒ NOT-EVALUATED.
#   --stable-dist <q>  the release build a consumer machine runs (default:
#                      ~/.local/share/quay/quay.js); used only to NAME the channel.
#   --agy <path>       the agy binary (default: `agy` on PATH).
#
# THREE-VALUED, NEVER BOOLEAN (hard rule 3b): agy missing, the registry unreadable, the dev dist
# absent, or a state that is neither of the two channels is NOT-EVALUATED (exit 3) — never a pass.
# Exit: 0 = one active registration in the requested channel · 1 = a reading disagrees · 2 = usage
#       · 3 = not evaluated.

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [--status|--dev|--release] [--home <dir>] [--dist <quay.js>] [--agy <path>]"; fi
  exit 0
fi
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd -P)"

MODE="status"
HOME_DIR="${HOME}"
DEV_DIST="${REPO_ROOT}/plugin/vendor/quay/dist/quay.js"
STABLE_DIST=""
AGY="${AGY_BIN:-agy}"

while [ $# -gt 0 ]; do
  case "$1" in
    --status) MODE="status"; shift ;;
    --dev) MODE="dev"; shift ;;
    --release) MODE="release"; shift ;;
    --home) HOME_DIR="$2"; shift 2 ;;
    --dist) DEV_DIST="$2"; shift 2 ;;
    --stable-dist) STABLE_DIST="$2"; shift 2 ;;
    --agy) AGY="$2"; shift 2 ;;
    *) echo "agy-mcp-sync: unknown argument: $1" >&2; exit 2 ;;
  esac
done

MCP_CONFIG="${HOME_DIR}/.gemini/config/mcp_config.json"
BACKUP="${MCP_CONFIG}.quay-release.bak"
BACKUP_SHA="${BACKUP}.sha256"
[ -n "$STABLE_DIST" ] || STABLE_DIST="${HOME_DIR}/.local/share/quay/quay.js"

FAILURES=()
NOT_EVALUATED=()
pass() { printf 'PASS: %s\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*"; FAILURES+=("$*"); }
skip() { printf 'NOT-EVALUATED: %s\n' "$*"; NOT_EVALUATED+=("$*"); }
note() { printf 'note: %s\n' "$*"; }

finish() {
  local code
  if [ "${#FAILURES[@]}" -gt 0 ]; then
    for f in "${FAILURES[@]}"; do printf 'FAILED: %s\n' "$f"; done
    printf '=== RESULT: FAIL (%d failed reading(s)) ===\n' "${#FAILURES[@]}"
    exit 1
  fi
  if [ "${#NOT_EVALUATED[@]}" -gt 0 ]; then
    for s in "${NOT_EVALUATED[@]}"; do printf 'NOT-EVALUATED: %s\n' "$s"; done
    printf '=== RESULT: NOT-EVALUATED (%d unread item(s)) ===\n' "${#NOT_EVALUATED[@]}"
    exit 3
  fi
  printf '=== RESULT: PASS (%s) ===\n' "${1:-ok}"
  exit 0
}

# ── the readings are agy's OWN, never this script's intentions ──────────────────────────────────
# `agy mcp list` is the host's report of what it will spawn (NAME TYPE STATUS COMMAND/URL). Reading
# the JSON here instead would parse a file we also write — a quantity the script produces itself is
# not a measurement of the host (hard rule 4b). The file is read for exactly one thing: the byte
# snapshot, where bytes ARE the contract.
AGY_CMD="$(command -v "$AGY" 2>/dev/null || true)"
AGY_LIST=""

read_list() {
  [ -n "$AGY_CMD" ] || return 1
  AGY_LIST="$(HOME="$HOME_DIR" "$AGY" mcp list 2>/dev/null)"
  [ $? -eq 0 ] || return 1
  # "No MCP servers configured." is a readable EMPTY registry, not an error.
  return 0
}

# Column 3 of the `agy mcp list` row for $1 (enabled|disabled); empty when there is no row.
row_status() {
  printf '%s\n' "$AGY_LIST" | awk -v n="$1" '$1 == n { print $3; exit }'
}
# The COMMAND/URL remainder of that row (argv joined; the path is its second token for stdio).
row_command() {
  printf '%s\n' "$AGY_LIST" | awk -v n="$1" '$1 == n { sub(/^[ \t]*[^ \t]+[ \t]+[^ \t]+[ \t]+[^ \t]+[ \t]+/, ""); print; exit }'
}
row_path() {
  printf '%s\n' "$AGY_LIST" | awk -v n="$1" '$1 == n { print $5; exit }'
}

# ── the channel: derived from the two rows' STATUS, and nothing else ────────────────────────────
# Prints one of: dev | release | dev-other | release-other | both | none | unreadable
channel() {
  if ! read_list; then printf 'unreadable'; return; fi
  local qs ds
  qs="$(row_status quay)"
  ds="$(row_status quay-dev)"
  if [ "$qs" = "enabled" ] && [ "$ds" = "enabled" ]; then printf 'both'; return; fi
  if [ "$ds" = "enabled" ]; then
    if [ "$(row_path quay-dev)" = "$DEV_DIST" ]; then printf 'dev'; else printf 'dev-other'; fi
    return
  fi
  if [ "$qs" = "enabled" ]; then
    if [ "$(row_path quay)" = "$STABLE_DIST" ]; then printf 'release'; else printf 'release-other'; fi
    return
  fi
  # Neither row is enabled: no channel is active (an absent row and a disabled one are the same
  # state here — and `--status` names that as its own NOT-EVALUATED cell, not as a pass).
  printf 'none'
}

# sha256 of one file, portably (GNU coreutils or Perl shasum — the manager-start.sh pair).
sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  else return 1; fi
}

print_readings() {
  note "home=${HOME_DIR} registry=${MCP_CONFIG}"
  note "dev dist=${DEV_DIST} (exists=$([ -s "$DEV_DIST" ] && echo yes || echo no))"
  note "stable dist=${STABLE_DIST} (exists=$([ -s "$STABLE_DIST" ] && echo yes || echo no))"
  if read_list; then
    local line
    while IFS= read -r line; do
      case "$line" in
        quay\ *|quay-dev\ *) note "agy mcp list: ${line}" ;;
      esac
    done <<EOF
${AGY_LIST}
EOF
  else
    note "agy mcp list could not be read"
  fi
  note "channel=$(channel)"
  [ -f "$BACKUP" ] && note "pre-dev snapshot present: ${BACKUP} (sha256 $(cat "$BACKUP_SHA" 2>/dev/null || echo unreadable))"
  return 0
}

# ── --status: a pure read ───────────────────────────────────────────────────────────────────────
judge_channel() {
  local ch="$1" want="$2"
  case "$ch" in
    unreadable)
      skip "agy mcp list could not be read (agy CLI missing at '${AGY}' or the registry unreadable) — the channel is unknown" ;;
    none)
      skip "no quay/quay-dev registration in ${MCP_CONFIG} — there is no channel to judge (run agy-plugin-install.sh, then this script)" ;;
    both)
      fail "BOTH 'quay' and 'quay-dev' are ENABLED — two channels are active at once (measured 2026-12-10: same-named skills from two plugins surface as duplicate commands; the switch exists to prevent exactly this)" ;;
    dev)
      if [ "$want" = "release" ]; then fail "'quay-dev' (the vendored build) is active; --release was asked for"; else pass "dev channel active: quay-dev -> ${DEV_DIST}; no 'quay' row (one registration)"; fi ;;
    release)
      if [ "$want" = "dev" ]; then fail "'quay' (${STABLE_DIST}) is active; --dev was asked for"; else pass "release channel active: quay -> ${STABLE_DIST} (one registration)"; fi ;;
    dev-other)
      if [ "$want" = "release" ]; then fail "'quay-dev' is active but spawns '$(row_path quay-dev)', not the requested dev dist ${DEV_DIST}"; else note "'quay-dev' is active and spawns '$(row_path quay-dev)' (a dev build outside this checkout — a reading, not a red)"; fi ;;
    release-other)
      if [ "$want" = "dev" ]; then fail "'quay' is active but spawns '$(row_path quay)' (not the dev dist); --dev was asked for"; else note "'quay' is active and spawns '$(row_path quay)' — NOT the stable dist ${STABLE_DIST} (a consumer install elsewhere; a reading, not a red)"; fi ;;
  esac
  return 0
}

if [ "$MODE" = "status" ]; then
  echo "=== agy-mcp-sync --status ==="
  print_readings
  judge_channel "$(channel)" "any"
  finish "status read"
fi

# ── switching needs a readable host and a runnable dev dist ─────────────────────────────────────
if [ -z "$AGY_CMD" ]; then
  skip "agy not found at '${AGY}' — the registry cannot be switched"
  finish
fi
if [ ! -s "$DEV_DIST" ]; then
  skip "the dev dist ${DEV_DIST} is missing or empty — build it (the vendored build is gitignored) or pass --dist"
  finish
fi
if ! read_list; then
  skip "agy mcp list could not be read for registry ${MCP_CONFIG}"
  finish
fi

# ── --dev ───────────────────────────────────────────────────────────────────────────────────────
if [ "$MODE" = "dev" ]; then
  echo "=== agy-mcp-sync --dev ==="
  # The snapshot is the RELEASE state. Only ever taken when a release row exists, and only once:
  # a second --dev must not overwrite it with the dev state it produced (that would make --release
  # restore "dev" and silently lose the operator's registration).
  if [ -f "$BACKUP" ]; then
    note "pre-dev snapshot already exists — keeping it (${BACKUP})"
    # Already in the dev state: never overwrite a `quay-dev` this script did not write.
    if [ -n "$(row_status quay-dev)" ] && [ "$(row_path quay-dev)" != "$DEV_DIST" ]; then
      fail "'quay-dev' points at '$(row_path quay-dev)', not this checkout's dev dist ${DEV_DIST} — refusing to overwrite a registration this script did not create"
      finish
    fi
  else
    # The snapshot IS the restore point, so it must be taken from a RELEASE-ONLY state:
    #   · no `quay-dev` row (a pre-existing one at a foreign path is state we must not destroy);
    #   · `quay` present and ENABLED (a disabled release row would snapshot a "no channel" state
    #     and --release would then restore nothing).
    if [ -z "$(row_status quay)" ]; then
      skip "no 'quay' registration to snapshot in ${MCP_CONFIG} — the release state this switch must be able to restore does not exist"
      finish
    fi
    if [ "$(row_status quay)" != "enabled" ]; then
      fail "'quay' is $(row_status quay), not enabled, and no pre-dev snapshot exists — the release state cannot be reconstructed; re-enable it by hand first (agy mcp enable quay)"
      finish
    fi
    if [ -n "$(row_status quay-dev)" ]; then
      if [ "$(row_path quay-dev)" != "$DEV_DIST" ]; then
        fail "a pre-existing 'quay-dev' points at '$(row_path quay-dev)' (not this checkout's dev dist ${DEV_DIST}) — switching would overwrite a registration this script did not create"
        finish
      fi
      if HOME="$HOME_DIR" "$AGY" mcp remove quay-dev >/dev/null 2>&1; then
        note "removed a stale 'quay-dev' (same dev dist, no snapshot) so the snapshot is a release-only state"
      else
        fail "could not remove the stale 'quay-dev' row before snapshotting"
        finish
      fi
    fi
    if cp -p "$MCP_CONFIG" "$BACKUP" && sha256_of "$BACKUP" > "$BACKUP_SHA"; then
      pass "snapshotted the pre-dev registry -> ${BACKUP} (sha256 $(cat "$BACKUP_SHA"))"
    else
      fail "could not snapshot ${MCP_CONFIG} -> ${BACKUP}; refusing to switch without a restore point"
      finish
    fi
  fi

  # Upsert the dev row, then REMOVE the release row — not merely disable it. MEASURED 2026-12-10 on
  # agy 1.5.27: a `disabled: true` user-level row is STILL SPAWNED and still enumerates its whole
  # tool cache (delete both caches, disable `quay`, start a session ⇒ `mcp/quay/` comes back with
  # all 29 schemas; remove the row instead ⇒ `mcp/quay/` stays empty). A disabled row would leave
  # "two servers co-existing" true in the session, which is the state this switch exists to prevent.
  # The snapshot is what makes the removal lossless: --release puts the row's exact bytes back.
  if HOME="$HOME_DIR" "$AGY" mcp add quay-dev node "$DEV_DIST" mcp >/dev/null 2>&1; then
    pass "upserted the user-level 'quay-dev' server -> node ${DEV_DIST} mcp"
  else
    fail "agy mcp add quay-dev failed"
    finish
  fi
  if [ -n "$(row_status quay)" ]; then
    if HOME="$HOME_DIR" "$AGY" mcp remove quay >/dev/null 2>&1; then
      pass "removed the 'quay' row (a disabled row still spawns — measured; the snapshot restores it byte-for-byte)"
    else
      fail "agy mcp remove quay failed — two servers would co-exist in the session"
      finish
    fi
  else
    note "'quay' was already absent"
  fi
  print_readings
  judge_channel "$(channel)" "dev"
  finish "dev channel"
fi

# ── --release ──────────────────────────────────────────────────────────────────────────────────
echo "=== agy-mcp-sync --release ==="
if [ -f "$BACKUP" ]; then
  # Restoring is the ONLY byte-exact way back. It is refused when the registry no longer carries
  # OUR `quay-dev` row (absent, or pointing somewhere else): at that point the difference is an
  # EDITOR's change, and overwriting it would silently discard state this tool did not create (the
  # 2026-12-07 --uninstall lesson).
  if [ -z "$(row_status quay-dev)" ] || [ "$(row_path quay-dev)" != "$DEV_DIST" ]; then
    fail "refusing to restore ${BACKUP}: ${MCP_CONFIG} does not carry this script's 'quay-dev' row (row='$(row_status quay-dev)', path='$(row_path quay-dev)'), so it has changed since this script wrote it — an operator edit is not this tool's to discard; inspect both files and restore by hand"
    finish
  fi
  if cp -p "$BACKUP" "$MCP_CONFIG"; then
    pass "restored ${MCP_CONFIG} from the pre-dev snapshot"
  else
    fail "could not restore ${MCP_CONFIG} from ${BACKUP}"
    finish
  fi
  expected="$(cut -d' ' -f1 "$BACKUP_SHA" 2>/dev/null || true)"
  actual="$(sha256_of "$MCP_CONFIG" || true)"
  if [ -n "$expected" ] && [ "$expected" = "$actual" ]; then
    pass "restored bytes match the snapshot (sha256 ${actual})"
  else
    fail "restored bytes do NOT match the snapshot (expected ${expected:-unreadable}, actual ${actual})"
    finish
  fi
  rm -f "$BACKUP" "$BACKUP_SHA"
  note "removed the snapshot (the release state is the live state again)"
else
  note "no pre-dev snapshot — undoing through agy's verbs"
  if [ -n "$(row_status quay-dev)" ]; then
    if HOME="$HOME_DIR" "$AGY" mcp remove quay-dev >/dev/null 2>&1; then
      pass "removed 'quay-dev'"
    else
      fail "agy mcp remove quay-dev failed"
    fi
  else
    note "no 'quay-dev' row to remove"
  fi
  if [ "$(row_status quay)" = "disabled" ]; then
    if HOME="$HOME_DIR" "$AGY" mcp enable quay >/dev/null 2>&1; then
      pass "re-enabled 'quay'"
    else
      fail "agy mcp enable quay failed"
    fi
  elif [ -z "$(row_status quay)" ]; then
    # --dev REMOVES the row, so the verb path has to put it back. This is the declared stable
    # registration (`agy mcp add quay node <stable dist> mcp`, the one agy-plugin-install.sh
    # writes); a host whose release row had a DIFFERENT command must be restored from a snapshot,
    # not from this default — which is exactly why --dev takes one.
    if HOME="$HOME_DIR" "$AGY" mcp add quay node "$STABLE_DIST" mcp >/dev/null 2>&1; then
      pass "re-registered 'quay' -> node ${STABLE_DIST} mcp (the declared stable registration)"
    else
      fail "agy mcp add quay failed"
    fi
  else
    note "'quay' was already enabled"
  fi
fi
print_readings
judge_channel "$(channel)" "release"
finish "release channel"
