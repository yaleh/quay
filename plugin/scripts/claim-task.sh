#!/usr/bin/env bash
# claim-task.sh — claim a task on the CLAIM REMOTE through ONE canonical claim-state ref.
# (gap-two-machine-collaboration-git-branch-claiming AC1/AC2/AC4; gap-claim-atomic-admission;
#  gap-claim-owner-generation-fencing.)
#
# WHY ONE REF. The per-task marker branch (`refs/heads/task/<id>`) is an atomic compare-and-swap
# PER REF, so two DISTINCT task ids never contend with each other: a Touches-overlap check run
# against a snapshot and then followed by a distinct-ref push admits BOTH overlapping candidates
# from the same stale snapshot (reproduced by plugin/test/claim-overlap-race.test.mjs). Admission
# therefore runs through ONE canonical ref —
#     refs/heads/quay/claim-ledger
# whose document lists every live admission and its declared `## Touches`, written with an
# EXPECTED-OLD-OID compare-and-swap (`claim-task.ts --admit`):
#
#   read ledger (complete snapshot) → evaluate Touches → CAS the ledger → push the task/<id> marker
#
# A CAS conflict is not a refusal: the complete snapshot is re-read and Touches RE-EVALUATED before
# another attempt. An AMBIGUOUS CAS result (the server may have applied it but the response was
# lost) is reconciled by reading the canonical ref, so a client never claims success from an
# unobserved state and never duplicates its admission.
#
# OWNER IDENTITY / GENERATION. Every admission carries an owner token and a generation; a RECLAIM
# (`--reclaim`) advances the generation and rotates the token, and the `task/<id>` marker commit
# message records the same pair. RELEASE (`--release`, relayed by release-task.sh) must present the
# identity its claim/reclaim returned (explicit --owner/--generation, else the per-clone record
# <git-common-dir>/quay-claim-owner/<id>.json): it is compared with the canonical entry, the marker
# is required to agree, the delete is leased on that exact marker oid, and only then is the entry
# dropped by an identity-checked CAS. A former owner's late release therefore deletes NOTHING.
#
# FAIL-CLOSED, UNCHANGED: without an explicit `--remote` / `$QUAY_CLAIM_REMOTE` this script exits 2
# — a single-machine workspace does not claim at all (the loop skips the claim step), so the
# unset-remote path is byte-for-behavior unchanged.
#
# Usage:
#   claim-task.sh <task-id> [--root <repo>] [--remote <remote>] [--check-touches] [--sync] [--dry-run] [--json]
#   claim-task.sh --status <task-id> [--root <repo>] [--remote <remote>]
#   claim-task.sh --reclaim <task-id> [--stale-after <hours>] [--root <repo>] [--remote <remote>] [--dry-run] [--json]
#   claim-task.sh --release <task-id> [--owner <token>] [--generation <n>] [--root <repo>] [--remote <remote>] [--dry-run] [--json]
#
#   --root          repo root (default: auto-derived from this script's location)
#   --remote        the claim remote (a git remote name or a filesystem path; GitHub origin in the
#                   branch-cutover model). Default: $QUAY_CLAIM_REMOTE; REQUIRED (fail-closed — no
#                   silent claim on an unstated remote).
#   --check-touches AC2: refuse the claim if the candidate's ## Touches overlap any in-flight task
#   --sync          BEFORE claiming, run the DOWNSYNC half of the bidirectional merge: pull the
#                   fork-baseline (default develop) from the claim remote into the local branch.
#                   A TRUE divergence FAILS CLOSED — the claim is refused, never a blind merge.
#   --sync-branch   the branch to downsync with --sync (default: develop — the FORK_BASELINE).
#   --dry-run       evaluate WITHOUT writing the canonical ref or pushing a marker
#   --json          emit the adapter's report (one JSON line)
#   --stale-after   (--reclaim) reclaim only when the existing claim's commit is older than
#                   this many hours (default 6)
#   --owner         (--release) the exact identity the claim/reclaim returned (default: the owner
#                   record this clone wrote for <task-id> and <remote>)
#   --generation    (--release) the generation the claim/reclaim returned (default: owner record)
#
# Exit codes:
#   0  claimed / reclaimed / released (the marker is on the claim remote), or --dry-run evaluated
#   1  refused: already-claimed / touches-overlap / reclaim not stale / stale-owner release /
#      marker moved. A refusal is a DECIDED verdict about an observed canonical state.
#   2  could not evaluate: usage / no claim remote / task file missing / the canonical claim state
#      could not be read or written (definite remote failure — never a refusal, never an admission)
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

# ── helpers ─────────────────────────────────────────────────────────────────────────────────────────

# A task id is ONE path segment of the task store (no spaces, no '/'), so it can never escape
# `tasks/` or name a different ref than the one the caller thinks.
validate_id() {
  local id="$1"
  case "$id" in
    ''|*' '*) echo "claim-task: invalid task id: '$id'" >&2; exit 2 ;;
    */*) echo "claim-task: task id must be a single path segment (no '/'): '$id'" >&2; exit 2 ;;
  esac
  if ! printf '%s' "$id" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._-]*$'; then
    echo "claim-task: invalid task id (must match ^[A-Za-z0-9][A-Za-z0-9._-]*$): '$id'" >&2
    exit 2
  fi
}

# relay_ts — run one claim-task.ts mode and hand its verdict + exit code through unchanged. The
# adapter owns the whole protocol (admission, marker publication, owner fencing, output); this
# wrapper validates, optionally downsyncs, and relays — never a second copy of the claim in shell.
relay_ts() {
  local rc
  node --no-warnings --experimental-strip-types "$SCRIPT_DIR/claim-task.ts" "$@"
  rc=$?
  case "$rc" in
    0|1|2) exit "$rc" ;;
    *) echo "claim-task: claim-state operation failed (exit ${rc}) — refusing (could not evaluate)" >&2; exit 2 ;;
  esac
}

# ── claim mode ─────────────────────────────────────────────────────────────────────────────────────

do_claim() {
  local id="$1"
  validate_id "$id"
  [ -n "$remote" ] || { echo "claim-task: no claim remote — set QUAY_CLAIM_REMOTE or pass --remote" >&2; exit 2; }
  [ -f "$repo_root/tasks/$id.md" ] || { echo "claim-task: task file not found: tasks/$id.md" >&2; exit 2; }

  # 0. --sync: the DOWNSYNC half of the bidirectional merge (two peer developers — "develop on latest").
  #    Pull the fork-baseline from the claim remote into the LOCAL branch BEFORE claiming, so this
  #    machine develops on the peer's latest (not a stale baseline). Fail-closed on a true divergence.
  if [ "${sync}" -eq 1 ]; then
    if [ -f "${SCRIPT_DIR}/sync-lag-check.sh" ]; then
      local sync_out sync_rc
      sync_out="$(bash "${SCRIPT_DIR}/sync-lag-check.sh" --root "${repo_root}" --branch "${sync_branch}" --remote "${remote}" --pull 2>&1)"
      sync_rc=$?
      printf '%s\n' "${sync_out}"
      if [ "${sync_rc}" -ne 0 ]; then
        echo "claim-task: --sync downsync FAILED (exit ${sync_rc}) — local ${sync_branch} and ${remote}/${sync_branch} diverged or remote unreachable; resolve before claiming (never a blind merge at claim time)" >&2
        exit 1
      fi
    else
      echo "claim-task: --sync requested but sync-lag-check.sh not found at ${SCRIPT_DIR}/sync-lag-check.sh; skipping downsync" >&2
    fi
  fi

  # 1. THE ADMISSION BOUNDARY (claim-task.ts `--admit`): one canonical claim-state ref, expected-
  #    old-OID CAS, complete snapshot + Touches re-evaluation after every conflict, ambiguous CAS
  #    reconciled from the ref, and the marker publication carrying the owner generation.
  local admit_args=(--admit --task "$repo_root/tasks/$id.md" --root "$repo_root" --remote "$remote")
  [ "${check_touches:-0}" -eq 1 ] && admit_args+=(--check-touches)
  [ "${dry_run:-0}" -eq 1 ] && admit_args+=(--dry-run)
  [ "${json:-0}" -eq 1 ] && admit_args+=(--json)
  relay_ts "${admit_args[@]}"
}

# ── reclaim mode (stale-claim recovery: advance the owner generation) ──────────────────────────────
# The staleness read, the canonical CAS that rotates the owner identity, and the leased marker
# republish all live in claim-task.ts (`--reclaim`). This wrapper relays.
do_reclaim() {
  local id="$1"
  validate_id "$id"
  [ -n "$remote" ] || { echo "claim-task: no claim remote — set QUAY_CLAIM_REMOTE or pass --remote" >&2; exit 2; }
  local reclaim_args=(--reclaim --task "$id" --root "$repo_root" --remote "$remote" --stale-after "$stale_after")
  [ "${dry_run:-0}" -eq 1 ] && reclaim_args+=(--dry-run)
  [ "${json:-0}" -eq 1 ] && reclaim_args+=(--json)
  relay_ts "${reclaim_args[@]}"
}

# ── release mode (owner-fenced: an old owner deletes nothing) ─────────────────────────────────────
# release-task.sh relays here. The identity comparison, the marker/entry agreement check, the
# leased delete, and the identity-checked entry drop are claim-task.ts `--release` — no shell copy.
do_release() {
  local id="$1"
  validate_id "$id"
  [ -n "$remote" ] || { echo "claim-task: no claim remote — set QUAY_CLAIM_REMOTE or pass --remote" >&2; exit 2; }
  local release_args=(--release --task "$id" --root "$repo_root" --remote "$remote")
  [ -n "$owner" ] && release_args+=(--owner "$owner")
  [ -n "$generation" ] && release_args+=(--generation "$generation")
  [ "${dry_run:-0}" -eq 1 ] && release_args+=(--dry-run)
  [ "${json:-0}" -eq 1 ] && release_args+=(--json)
  relay_ts "${release_args[@]}"
}

# ── status mode ─────────────────────────────────────────────────────────────────────────────────────

do_status() {
  local id="$1"
  validate_id "$id"
  [ -n "$remote" ] || { echo "claim-task: no claim remote — set QUAY_CLAIM_REMOTE or pass --remote" >&2; exit 2; }

  local heads
  heads="$(git -C "$repo_root" ls-remote --heads "$remote" 'refs/heads/task/*' 2>&1)" || {
    echo "claim-task: shared claim remote unreachable: $remote" >&2
    printf '%s\n' "$heads" >&2
    exit 2
  }
  local sha
  sha="$(printf '%s\n' "$heads" | awk -v ref="refs/heads/task/$id" '$2 == ref {print $1}' | head -1)"
  if [ -z "$sha" ]; then
    echo "unclaimed: task/$id (no claim branch on $remote)"
    exit 0
  fi

  local info
  info="$(git -C "$repo_root" fetch -q "$remote" "refs/heads/task/$id" 2>/dev/null \
    && git -C "$repo_root" log -1 --format='%ai|%s' FETCH_HEAD 2>/dev/null || echo 'unknown|unknown')"
  echo "claimed: task/$id sha=$sha $info"
  exit 0
}

# ── arg parse ────────────────────────────────────────────────────────────────────────────────────────

mode="claim"
check_touches=0
dry_run=0
sync=0
sync_branch="develop"
stale_after=6
json=0
owner=""
generation=""
id=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --root) repo_root="$2"; shift 2 ;;
    --remote) remote="$2"; shift 2 ;;
    --check-touches) check_touches=1; shift ;;
    --sync) sync=1; shift ;;
    --sync-branch) sync_branch="$2"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    --json) json=1; shift ;;
    --status) mode="status"; shift ;;
    --release) mode="release"; shift ;;
    --reclaim) mode="reclaim"; shift ;;
    --stale-after) stale_after="$2"; shift 2 ;;
    --owner) owner="$2"; shift 2 ;;
    --generation) generation="$2"; shift 2 ;;
    --help|-h) sed -n '2,62p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "claim-task: unknown option: $1" >&2; exit 2 ;;
    *) id="$1"; shift ;;
  esac
done

if [ -z "$id" ]; then
  echo "claim-task: missing task id" >&2
  sed -n '2,62p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
  exit 2
fi

case "$mode" in
  claim)   do_claim "$id" ;;
  status)  do_status "$id" ;;
  reclaim) do_reclaim "$id" ;;
  release) do_release "$id" ;;
esac
