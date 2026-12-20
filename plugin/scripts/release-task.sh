#!/usr/bin/env bash
# release-task.sh — RELEASE a claimed task: delete the `task/<id>` claim branch on the shared bare
# repo (gap-two-machine-collaboration-git-branch-claiming, AC1), FENCED BY OWNER GENERATION
# (gap-claim-owner-generation-fencing).
#
# Protocol: merge + delete = release. After the task's work is merged into `integration` (the
# pending-verification merge point), the claiming machine deletes the claim marker on the shared
# repo so the next machine can claim the task. The marker is a PURE existence signal — deleting it
# never touches the merged work (which lives on `integration`).
#
# WHAT A RELEASE IS NOW: a compare-and-swap on the OWNER IDENTITY the claim/reclaim returned, not
# on the marker's mere existence. Before this fencing, `release` checked that `task/<id>` existed
# and then issued an unqualified delete, so an owner whose claim had been RECLAIMED could delete
# the replacement claim when it came back late. The whole operation lives in claim-task.ts
# (`--release`); this script validates, resolves the remote/identity flags, and relays:
#   1. identity = --owner/--generation, else the per-clone owner record this checkout wrote when it
#      claimed (<git-common-dir>/quay-claim-owner/<id>.json); no identity ⇒ exit 2, nothing deleted;
#   2. that identity must match the CANONICAL entry, else `release-refused: stale-owner` (exit 1)
#      and the replacement claim is untouched;
#   3. the marker must record the same generation/token, and the delete is LEASED on the exact
#      marker oid that was verified (`git push --delete --force-with-lease`), so a marker that was
#      republished in the window is not deleted;
#   4. only then is the canonical entry dropped, by identity-checked CAS; an ambiguous result is
#      reconciled from the remote before anything is claimed as done.
# Releasing an already-gone claim is a no-op reported as "nothing to release" (idempotent).
#
# Usage:
#   release-task.sh <task-id> [--root <repo>] [--remote <remote>]
#                   [--owner <token>] [--generation <n>] [--dry-run] [--json]
#   --root / --remote are the same as claim-task.sh (default remote: $QUAY_CLAIM_REMOTE).
#   --owner / --generation are the identity the claim/reclaim returned; omit them to use this
#   clone's owner record.
#
# Exit codes:
#   0  released (current owner), or already gone
#   1  refused: stale owner (a newer generation holds the claim) / the marker moved concurrently
#   2  usage / no claim remote / no verifiable owner identity / remote or canonical state unreadable
# ── 统一 --help（gap-scripts-sprawl：用法在前、退出 0、无业务副作用）────────────────────
if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [参数…]"; fi
  exit 0
fi
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(cd "$SCRIPT_DIR/../.." && pwd -P)"
remote="${QUAY_CLAIM_REMOTE:-}"
dry_run=0
json=0
owner=""
generation=""
id=""

validate_id() {
  local v="$1"
  case "$v" in
    ''|*' '*) echo "release-task: invalid task id: '$v'" >&2; exit 2 ;;
    */*) echo "release-task: task id must be a single path segment (no '/'): '$v'" >&2; exit 2 ;;
  esac
  if ! printf '%s' "$v" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._-]*$'; then
    echo "release-task: invalid task id (must match ^[A-Za-z0-9][A-Za-z0-9._-]*$): '$v'" >&2
    exit 2
  fi
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --root) repo_root="$2"; shift 2 ;;
    --remote) remote="$2"; shift 2 ;;
    --owner) owner="$2"; shift 2 ;;
    --generation) generation="$2"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    --json) json=1; shift ;;
    --help|-h) sed -n '2,37p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "release-task: unknown option: $1" >&2; exit 2 ;;
    *) id="$1"; shift ;;
  esac
done

if [ -z "$id" ]; then
  echo "release-task: missing task id" >&2
  sed -n '2,37p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
  exit 2
fi
validate_id "$id"
[ -n "$remote" ] || { echo "release-task: no claim remote — set QUAY_CLAIM_REMOTE or pass --remote" >&2; exit 2; }

# The one implementation of a release lives in claim-task.ts (`--release`); this entry relays so
# the ledger document is never edited by a second codec and the owner fence has ONE home.
release_args=(--release "$id" --root "$repo_root" --remote "$remote")
[ -n "$owner" ] && release_args+=(--owner "$owner")
[ -n "$generation" ] && release_args+=(--generation "$generation")
[ "$dry_run" -eq 1 ] && release_args+=(--dry-run)
[ "$json" -eq 1 ] && release_args+=(--json)
exec bash "${SCRIPT_DIR}/claim-task.sh" "${release_args[@]}"
