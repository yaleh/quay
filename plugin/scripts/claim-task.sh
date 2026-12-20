#!/usr/bin/env bash
# claim-task.sh — claim a task on the CLAIM REMOTE through ONE canonical claim-state ref.
# (gap-two-machine-collaboration-git-branch-claiming AC1/AC2/AC4; gap-claim-atomic-admission.)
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
# unobserved state and never duplicates its admission. Same-task and overlapping-Touches candidates
# cannot both be admitted; disjoint ones both can.
#
# The `task/<id>` marker is still pushed after admission — it stays the durable per-task existence
# signal that `--status` / `--reclaim` (and older clients) read — and `release-task.sh` deletes it
# and drops the canonical entry together.
#
# FAIL-CLOSED, UNCHANGED: without an explicit `--remote` / `$QUAY_CLAIM_REMOTE` this script exits 2
# — a single-machine workspace does not claim at all (the loop skips the claim step), so the
# unset-remote path is byte-for-behavior unchanged.
#
# Usage:
#   claim-task.sh <task-id> [--root <repo>] [--remote <remote>] [--check-touches] [--sync] [--dry-run] [--json]
#   claim-task.sh --status <task-id> [--root <repo>] [--remote <remote>]
#   claim-task.sh --reclaim <task-id> [--stale-after <hours>] [--root <repo>] [--remote <remote>]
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
#   --dry-run       evaluate the admission WITHOUT writing the canonical ref or pushing the marker
#   --json          emit the admission report (one JSON line) + a marker line (one JSON line)
#   --stale-after   (--reclaim only) reclaim only when the existing claim's commit is older than
#                   this many hours (default 6)
#
# Exit codes:
#   0  claimed (the ledger CAS admitted it and the task/<id> marker is on the claim remote)
#   1  refused: already-claimed / touches-overlap / marker push rejected / reclaim not stale /
#      --sync divergence. A refusal is a DECIDED verdict about an observed canonical state.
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
EMPTY_TREE="$(git hash-object -w -t tree /dev/null 2>/dev/null || git hash-object -t tree /dev/null)"

# ── helpers ─────────────────────────────────────────────────────────────────────────────────────────

# A branch ref must point to a commit; the claim marker is an orphan commit on the empty tree whose
# author date == claim time. The commit message records who/what/when for --status / --reclaim.
marker_commit() {
  local id="$1" host iso
  host="$(hostname 2>/dev/null || echo unknown)"
  iso="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  git -C "$repo_root" commit-tree "$EMPTY_TREE" -m "quay-claim ${id} ${host} ${iso}"
}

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

# ── claim mode ──────────────────────────────────────────────────────────────────────────────────────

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

  # 1. THE ADMISSION BOUNDARY: one canonical claim-state ref, expected-old-OID CAS, complete
  #    snapshot + Touches re-evaluation after every conflict, ambiguous CAS reconciled from the ref.
  #    The decision logic is entirely in claim-task.ts (no second copy here); this wrapper only
  #    translates its exit code and publishes the per-task marker afterwards.
  local admit_args=(--admit --task "$repo_root/tasks/$id.md" --root "$repo_root" --remote "$remote")
  [ "${check_touches:-0}" -eq 1 ] && admit_args+=(--check-touches)
  [ "${dry_run:-0}" -eq 1 ] && admit_args+=(--dry-run)
  [ "${json:-0}" -eq 1 ] && admit_args+=(--json)

  local admit_out admit_rc
  admit_out="$(node --no-warnings --experimental-strip-types "$SCRIPT_DIR/claim-task.ts" "${admit_args[@]}")"
  admit_rc=$?
  # --json: claim-task.ts already wrote the admission report (one JSON line) to stdout, so no human
  # line may follow it. This helper is the ONLY other stdout producer in that mode: one line naming
  # what the marker publication did (the admission report and the marker outcome are separate facts).
  marker_line() { [ "${json:-0}" -eq 1 ] && printf '{"task":"%s","marker":"%s","verdict":"%s"}\n' "$id" "$1" "$2"; }
  # In --json mode the admission report is the FIRST line, for every exit code (the marker line
  # below is the only thing that follows it). Non-JSON human output is emitted per branch.
  { [ "${json:-0}" -eq 1 ] && [ -n "$admit_out" ]; } && printf '%s\n' "$admit_out"
  case "$admit_rc" in
    0) ;; # admitted (or, with --dry-run, evaluated as claimable)
    1) [ "${json:-0}" -eq 0 ] && [ -n "$admit_out" ] && printf '%s\n' "$admit_out"; marker_line skipped refused; exit 1 ;;
    2) marker_line skipped remote-failure; exit 2 ;; # claim-task.ts wrote the cause to stderr
    *) echo "claim-task: claim-state admission failed (exit ${admit_rc}) — refusing (could not evaluate)" >&2; exit 2 ;;
  esac

  # 2. Dry-run? the admission was evaluated; nothing was written (no ledger CAS, no marker).
  if [ "${dry_run:-0}" -eq 1 ]; then
    marker_line skipped would-claim
    [ "${json:-0}" -eq 0 ] && echo "would-claim: task/$id → $remote (dry-run; no branch pushed)"
    exit 0
  fi

  # 3. Publish the per-task marker — the durable existence signal `--status` / `--reclaim` read.
  #    The canonical ref already admitted the candidate, so a rejection here means another machine
  #    holds the marker: report it as such (the canonical entry goes stale and self-heals).
  local mark
  mark="$(marker_commit "$id")"
  if git -C "$repo_root" push -q "$remote" "$mark:refs/heads/task/$id" 2>/dev/null; then
    marker_line pushed claimed
    [ "${json:-0}" -eq 0 ] && echo "claimed: task/$id → $remote"
    exit 0
  else
    marker_line rejected already-claimed
    [ "${json:-0}" -eq 0 ] && echo "already-claimed: task/$id marker push rejected on $remote (another machine claimed the marker first)"
    exit 1
  fi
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

# ── reclaim mode (stale-claim recovery) ─────────────────────────────────────────────────────────────

do_reclaim() {
  local id="$1"
  validate_id "$id"
  [ -n "$remote" ] || { echo "claim-task: no claim remote — set QUAY_CLAIM_REMOTE or pass --remote" >&2; exit 2; }

  local heads
  heads="$(git -C "$repo_root" ls-remote --heads "$remote" 'refs/heads/task/*' 2>&1)" || {
    echo "claim-task: shared claim remote unreachable: $remote" >&2
    printf '%s\n' "$heads" >&2
    exit 2
  }
  local cur
  cur="$(printf '%s\n' "$heads" | awk -v ref="refs/heads/task/$id" '$2 == ref {print $1}' | head -1)"
  if [ -z "$cur" ]; then
    echo "unclaimed: task/$id (no claim branch to reclaim — claim it normally)"
    exit 1
  fi

  # Staleness gate: read the existing claim commit's author date. Only a claim OLDER than
  # --stale-after hours may be taken over (never a fresh claim — that is the other machine's live
  # work). An unreadable claim commit is treated as stale-eligible? NO — fail-closed: refuse.
  local authordate now_epoch stale_epoch stale_threshold
  if ! git -C "$repo_root" fetch -q "$remote" "refs/heads/task/$id" 2>/dev/null; then
    echo "reclaim-refused: task/$id claim unreadable on $remote (fetch failed) — do not guess" >&2
    exit 1
  fi
  authordate="$(git -C "$repo_root" log -1 --format='%ai' FETCH_HEAD 2>/dev/null || true)"
  if [ -z "$authordate" ]; then
    echo "reclaim-refused: task/$id claim has no readable author date on $remote — do not guess" >&2
    exit 1
  fi
  now_epoch="$(date +%s)"
  stale_epoch="$(date -d "$authordate" +%s 2>/dev/null || echo '')"
  if [ -z "$stale_epoch" ]; then
    echo "reclaim-refused: task/$id cannot parse claim author date '$authordate' — do not guess" >&2
    exit 1
  fi
  stale_threshold=$((stale_after * 3600))
  if [ $((now_epoch - stale_epoch)) -lt "$stale_threshold" ]; then
    local age_h
    age_h="$(awk -v d="$((now_epoch - stale_epoch))" 'BEGIN { printf "%.1f", d/3600 }')"
    echo "reclaim-refused: task/$id claim is ${age_h}h old (< ${stale_after}h) — not stale"
    exit 1
  fi

  # CAS-safe takeover: --force-with-lease only wins if the remote ref is STILL what we observed.
  # Two concurrent reclaims of the same stale claim → one wins, one is refused.
  local mark
  mark="$(marker_commit "$id")"
  if git -C "$repo_root" push -q --force-with-lease="refs/heads/task/$id:$cur" "$remote" "$mark:refs/heads/task/$id" 2>/dev/null; then
    echo "reclaimed: task/$id (took over stale claim on $remote)"
    exit 0
  else
    echo "reclaim-failed: task/$id force-with-lease push refused on $remote (claim moved concurrently)"
    exit 1
  fi
}

# ── arg parse ────────────────────────────────────────────────────────────────────────────────────────

mode="claim"
check_touches=0
dry_run=0
sync=0
sync_branch="develop"
stale_after=6
json=0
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
    --reclaim) mode="reclaim"; shift ;;
    --stale-after) stale_after="$2"; shift 2 ;;
    --help|-h) sed -n '2,54p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "claim-task: unknown option: $1" >&2; exit 2 ;;
    *) id="$1"; shift ;;
  esac
done

if [ -z "$id" ]; then
  echo "claim-task: missing task id" >&2
  sed -n '2,54p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
  exit 2
fi

case "$mode" in
  claim)   do_claim "$id" ;;
  status)  do_status "$id" ;;
  reclaim) do_reclaim "$id" ;;
esac
