#!/usr/bin/env bash
# refresh-worktree-quay.sh — copy the MAIN checkout's current `.quay/` (config/gates/runtime
# carriers) into a linked WORKTREE's `.quay/` as a snapshot, so a full suite running IN the
# worktree (`cd ${worktree} && bash scripts/test.sh`) reads the SAME gitignored .quay/ data as a
# main-checkout run.
#
# WHY THIS EXISTS (gap-fan-in-worktree-quay-provisioning):
#   `.quay/` is gitignored ⇒ `git worktree add` copies NONE of it. The fan-in full suite runs
#   DIRECTLY in the task worktree (`cd ${worktree} && bash scripts/test.sh` — no
#   full-suite-runner provisioning step), so `<worktree>/.quay/config.yml` was absent or stale ⇒
#   the suite's repo-root resolution (`_findRepoRoot` walks up to `<worktree>/.quay/config.yml`)
#   plus the config/gates tests (M63 ts-typecheck, blocked-signal, cap-from-gate, monitor-mount,
#   run-identity — ruled-gap fan-in: 72 environmental REDs across 22 gate/telemetry/resource test
#   files, ALL green on the main checkout) failed environmentally. This is the OTHER half of
#   gap-gitignored-carriers: the carriers fix (QUAY_MAIN_CHECKOUT, full-suite-runner.ts) pointed
#   CHECKERS at the main checkout; this fixes the SUITE reading the worktree's OWN stale/absent
#   .quay/.
#
# WHAT A SNAPSHOT NEEDS (gap-worktree-quay-snapshot-copies-multi-gb-ledgers, 2026-11-06):
#   The suite needs the worktree `.quay/` to carry CURRENT state — `config.yml` (repo-root
#   resolution + provider map), gate definitions, control state (`worker-control.json`,
#   `promotion-control.json`), driver pid/anchor files, and the small current-state `.json`
#   carriers. It does NOT need the main checkout's append-only WRITE HISTORY.
#   Measured before this policy (this host, 2026-11-06): the main `.quay/` is 8.1 GB / 8,476 files;
#   the copy set alone was 4.02 GB across 8,385 files, of which the round ledgers were 3.4 GB
#   (`meta-driver-round.jsonl` 1.99 GB, `goal-round.jsonl` 349 MB, `measure-history.jsonl` 296 MB,
#   `verification-round.jsonl` 274 MB, `gate-events.jsonl` 206 MB …) and per-run debris
#   (`suite-load-*`, `*.log`) most of the FILE COUNT. One refresh cost 56.0 s and 8,129 `cp` +
#   8,130 `mkdir` + 8,129 `dirname` execs (24,390 execve total) — the dominant residual process
#   churn on this host once every suite had stopped.
#
# SEMANTICS (each mechanically enforced):
#   - Snapshot, NOT symlink: the worktree suite may WRITE its own .quay/ (checker-cost.jsonl,
#     gate-events via tmp, state files) — writes land in the worktree's copy, never the main.
#   - The exclusion set lives in ONE data declaration (`REFRESH_SNAPSHOT_EXCLUDE`, below) and does
#     two jobs: (a) it is turned into git pathspec excludes, so excluded paths are not even
#     ENUMERATED (the old hand-written `:(exclude).quay/node-compile-cache/**` was the only one, and
#     dropping it re-costs ~23 s per invocation on 346K+ ignored cache files); (b) it is the
#     per-path decision in the copy loop; (c) it prunes stale copies from a worktree snapshot made
#     before the policy existed. A new carrier is copied automatically — the declaration only names
#     what a snapshot must NOT carry.
#   - `&& self-check`: `REFRESH_SNAPSHOT_MAX_BYTES` bounds the snapshot; over ⇒ exit 3 (loud), and a
#     carrier that is not declared above cannot silently re-inflate every worktree. Unmeasurable ⇒
#     `NOT-EVALUATED` — a DISTINCT value, never reported as "within bound" ( epistemology hard rule
#     3b: a judge that cannot read its input must not return the same shape as "pass").
#   - Idempotent (cp -p overwrites stale copies). No-op on a main-checkout run (the guard below
#     detects the worktree IS the main).
#   - Config source = --root, else QUAY_MAIN_CHECKOUT (full-suite-runner's one-shot sets it), else
#     the git-derived main worktree (fan-in direct path — git rev-parse --git-common-dir: the parent
#     of the shared .git dir; ORDER-INDEPENDENT, not the first `git worktree list` entry).
#
# Usage:
#   bash plugin/scripts/refresh-worktree-quay.sh <worktree> [--root <main-repo>] [--dry-run]
#   bash plugin/scripts/refresh-worktree-quay.sh --quota-reflink-check [--probe-dir <dir>]
#
# Exit codes: 0 = refreshed (or no-op); 2 = usage/env error; 3 = snapshot exceeds
# REFRESH_SNAPSHOT_MAX_BYTES (the copy already happened; the caller should surface it, not ignore it).
# --quota-reflink-check: 0 = the 口径 HOLDS (reflink charged full, hardlink ≈0); 4 = NOT-EVALUATED
# (no quota / no reflink support — a DISTINCT value, never the passing shape, 硬规则 3b);
# 5 = a half FAILED (the 口径 this script reports savings in does not hold on this host).

# ── SAVINGS 口径 self-check (AC6) ───────────────────────────────────────────────────────────────
# The whole point of this task's numbers is that they are SAVINGS, and a saving is a quota reading:
#   · `du -sb`              = an UPPER BOUND on what a snapshot holds (apparent bytes).
#   · `quota -v` blocks     = the DIRECT quantity (1K blocks the kernel charges this uid).
#   · reflink               = shares EXTENTS; the XFS user quota charges it IN FULL. So a reflink
#                             copy is NOT free and `cp --reflink=auto` proves nothing.
#   · hardlink / not copying= the ONLY zero-cost outcomes.
# This mode is the 64 MiB controlled experiment that keeps the claim falsifiable instead of a slogan:
# write 64 MiB, reflink it, hardlink it, and read the quota delta at every step. ⛔ The probe MUST be
# on the SAME FILESYSTEM as the quota'd mount — on this host `/tmp` is the un-quota'd ext4 root, so a
# probe there reads a delta of 0 for every arm and the experiment would be vacuous (硬规则 4 推论二).
_quota_blocks_kib() {
  command -v quota >/dev/null 2>&1 || return 1
  quota -v 2>/dev/null | awk 'NF>=3 && $1 ~ /^\/dev\// && $2 ~ /^[0-9]+$/ { print $2; exit }'
}
_quota_reflink_check() {
  local probe_dir="${1:-}" q0 q1 q2 q3 write_d reflink_d hard_d
  command -v du >/dev/null 2>&1 || { echo "quota-reflink-check: NOT-EVALUATED — du missing" >&2; return 4; }
  command -v dd >/dev/null 2>&1 || { echo "quota-reflink-check: NOT-EVALUATED — dd missing" >&2; return 4; }
  command -v quota >/dev/null 2>&1 || { echo "quota-reflink-check: NOT-EVALUATED — quota(1) missing (no user quota on this host)" >&2; return 4; }
  q0="$(_quota_blocks_kib)" || { echo "quota-reflink-check: NOT-EVALUATED — quota -v names no quota'd filesystem" >&2; return 4; }
  [ -n "${q0}" ] || { echo "quota-reflink-check: NOT-EVALUATED — quota -v names no quota'd filesystem" >&2; return 4; }
  [ -n "${probe_dir}" ] || probe_dir="$(pwd -P)"
  [ -d "${probe_dir}" ] || { echo "quota-reflink-check: NOT-EVALUATED — probe dir not found: ${probe_dir}" >&2; return 4; }
  _probe="$(mktemp -d "${probe_dir%/}/quota-reflink-probe-XXXXXXXX")" || { echo "quota-reflink-check: NOT-EVALUATED — cannot create a probe dir" >&2; return 4; }
  trap 'rm -rf "${_probe:-}"' EXIT
  dd if=/dev/zero of="${_probe}/src.bin" bs=1M count=64 conv=fsync status=none 2>/dev/null \
    || { echo "quota-reflink-check: NOT-EVALUATED — cannot write the 64 MiB probe" >&2; return 4; }
  q1="$(_quota_blocks_kib)"
  # If the probe's filesystem carries no quota, every delta reads 0 ⇒ NOT-EVALUATED, not "hardlink ok".
  write_d=$(( ${q1:-0} - ${q0:-0} ))
  if [ "${write_d}" -lt 65536 ]; then
    echo "quota-reflink-check: NOT-EVALUATED — writing 64 MiB moved the quota by only ${write_d} KiB; this probe is NOT on the quota'd filesystem, so no arm below would mean anything" >&2
    return 4
  fi
  if ! cp --reflink=always "${_probe}/src.bin" "${_probe}/reflink.bin" 2>/dev/null; then
    echo "quota-reflink-check: NOT-EVALUATED — this filesystem cannot reflink (cp --reflink=always failed)" >&2
    return 4
  fi
  q2="$(_quota_blocks_kib)"
  reflink_d=$(( ${q2:-0} - ${q1:-0} ))
  # The hardlink arm is read BEFORE the reflink copy is removed — removing it frees the (fully
  # charged) 64 MiB and would masquerade as a hardlink "cost" of −65,536 KiB.
  ln "${_probe}/src.bin" "${_probe}/hard.bin" || { echo "quota-reflink-check: NOT-EVALUATED — hardlink failed" >&2; return 4; }
  q3="$(_quota_blocks_kib)"
  hard_d=$(( ${q3:-0} - ${q2:-0} ))
  echo "quota-reflink-check: 64 MiB probe on $(cd "${probe_dir}" && pwd -P) — write=${write_d} KiB · reflink=${reflink_d} KiB · hardlink=${hard_d} KiB" >&2
  if [ "${reflink_d}" -lt 58982 ] || [ "${hard_d}" -gt 4096 ] || [ "${hard_d}" -lt -4096 ]; then
    echo "quota-reflink-check: 口径 FAILED — expected reflink≈+65,536 KiB (charged FULL) and hardlink≈0; reflink=${reflink_d} hardlink=${hard_d}" >&2
    return 5
  fi
  echo "quota-reflink-check: 口径 HOLDS — reflink=${reflink_d} KiB (full ⇒ quota charges reflinks in full) · hardlink=${hard_d} KiB (≈0) ⇒ report savings in quota blocks, never in du/reflink" >&2
  return 0
}

if [ "${1:-}" = "--quota-reflink-check" ]; then
  shift
  _qc_probe=""
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --probe-dir) _qc_probe="${2:-}"; shift 2 ;;
      *) echo "refresh-worktree-quay: unexpected arg for --quota-reflink-check: $1" >&2; exit 2 ;;
    esac
  done
  _quota_reflink_check "${_qc_probe}"
  exit $?
fi

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  echo "refresh-worktree-quay.sh — snapshot the main checkout's .quay/ (config/gates/runtime carriers) into a linked worktree so the full suite running there reads the same data as a main run"
  echo "usage: bash plugin/scripts/refresh-worktree-quay.sh <worktree> [--root <main-repo>] [--dry-run]"
  echo "       bash plugin/scripts/refresh-worktree-quay.sh --quota-reflink-check [--probe-dir <dir>]"
  echo "exit: 0 refreshed/no-op; 2 usage/env error; 3 snapshot over REFRESH_SNAPSHOT_MAX_BYTES (base: NOT-EVALUATED)"
  echo "exit (--quota-reflink-check): 0 口径 holds (reflink charged full, hardlink≈0); 4 NOT-EVALUATED; 5 口径 FAILED"
  exit 0
fi

set -uo pipefail

# ─────────────────────────────────────────────────────────────────────────────────────────────
# SNAPSHOT POLICY — the ONLY place the exclusion set lives. Data, not literals scattered through
# the copy loop. `plugin/test/refresh-worktree-quay.test.mjs` parses this block (markers included)
# and cross-checks it against the script's real behaviour: add a name here ⇒ it must stop being
# copied; remove it ⇒ it must be copied again.
# >>> REFRESH_SNAPSHOT_POLICY
# Globs are relative to `.quay/`. An entry means BOTH:
#   (a) never copy it from the main checkout into a worktree snapshot, and
#   (b) prune it from a worktree snapshot that still holds a stale copy (a worktree created before
#       this policy existed) — so an existing 4 GB snapshot shrinks on the next refresh.
# A leading `!` marks the CACHE CLASS: never copied, but the worktree's OWN copy is preserved —
# `scripts/test.sh:339` points NODE_COMPILE_CACHE at `<repo_root>/.quay/node-compile-cache`, and
# deleting the worktree's own warm cache on every refresh would re-pay compilation every run.
REFRESH_SNAPSHOT_EXCLUDE=(
  "!node-compile-cache/**"
  # Nested deliver-pipeline worktrees (~190 MB each): git lists them as a single directory entry, so
  # the copy loop can only ever fail on them (`cp: -r not specified`). Cache class, not prune class —
  # a real build worktree must never be deleted by a refresh.
  "!deliver-worktree-*"
  # `archive/**` is the WRITE HISTORY `carrier-retention.ts` moves carriers into (retention moves,
  # never deletes). A snapshot needs current state, not history — the same reason the `*-round.jsonl`
  # live ledgers above are excluded. Measured on this host 2026-12-12: main `.quay/` snapshot口径
  # 795,825,786 B (758 MiB, over the 512 MiB bound), of which `.quay/archive` = 555,735,697 B (530 MiB,
  # dominated by the 2026-12-07 retention-switch segments). Excluding it needs no reader change today:
  # no runtime reads `.quay/archive` by position (`plugin/scripts` hits are `carrier-retention.ts`
  # itself), the only full-history entry point `materializeAllRecords` has NO caller, and 2026-12-07
  # ruled that live-window readings are accepted (`.quay/config.yml:556-564`). NOT `!`-prefixed ⇒ it is
  # also PRUNED from worktree snapshots made before this policy (second semantics below).
  "archive/**"
  # ── `reports/**` 的 report/run-store 载体（commit 8047248d2, 2026-12-23 引入）───────────────
  # WHY (gap-refresh-snapshot-reports-carrier-over-bound-swallowed): `reports/` 是【在排除声明之后】
  # 新增的载体类，按本声明的语义「新载体自动进快照」，它一出现就进了每一个 worktree 快照 —— 生产实测
  # worktree `.quay` 4587 / 9035 / 4810 MiB = 512 MiB 上限的 9–17 倍，其中 `reports/runs` +
  # `reports/snapshots` 的 worktree 独有 inode 占 **4.47 GiB**。它不是 worktree 自产的（census：
  # worktree 中主仓不存在的 runs/snapshots 路径 = 0），是一次纯冗余复制。
  # `runs/**` + `snapshots/**` 是 append-only 的【每次 run 的历史】，与上面的 `*-round.jsonl` /
  # `archive/**` 同类：快照要的是当前状态，不是历史 ⇒ 非 `!`（不复制 **且** 从存量 worktree prune）。
  "reports/runs/**"
  "reports/snapshots/**"
  # `reports/model-shards/**` 是 CACHE 类，不是历史：不复制（worktree 不该拿主仓的 resume cache），
  # 但各自副本保留（`!`）—— 删掉正在写的分片会把一次进行中的 run 打断。代价明确记录：worktree
  # 拿不到主仓分片，续跑要重算。
  "!reports/model-shards/**"
  # `prebuilt-dist/**` — the content-addressed BUILD CACHE (`build-dist.mjs` keeps one directory per
  # bundle hash; the suite consumes `packages/*/dist` + `plugin/vendor/*/dist`, never this tree — see
  # `prebuilt-dist-preflight.sh`'s `prebuilt_dist_bundles()`). Same class as `node-compile-cache`:
  # the worktree regenerates its own, so copying main's into it is pure duplication, while pruning it
  # would break a build in flight ⇒ `!` (never copied, never pruned, NOT counted toward the bound).
  # WHY IT IS HERE AT ALL: the AC3 sweep measured it as the RESIDUE after the reports fix — goal GOAL
  # worktrees went 9035 → 1073 MiB and 8684 → 839 MiB, still over the bound, of which
  # `.quay/prebuilt-dist` alone was 873 MB in `goal-GOAL-926`. Without this entry the new hard gate
  # (`scripts/test.sh` exit 3 ⇒ red) would red those worktrees for a CACHE, which is a false red.
  "!prebuilt-dist/**"
  # ⛔ `reports/latest.json` 与 `reports/previews/**` 有意【不写进】本清单：它们是【当前状态】载体，
  # 被**按位置**读 —— `plugin/scripts/report-refresh-routine.ts` 的 `LATEST_POINTER_REL` =
  # `.quay/reports/latest.json`，AC-1008 读 `.quay/reports/previews/<revisionId>.json`。把清单写成
  # `reports/**` 会把它们一起掐掉（`plugin/test/refresh-worktree-quay.test.mjs` 的 AC2r 反例臂钉死）。
  # 活着的 `git worktree`（`worker-fan-in.ts` 的 goal→develop 并入父根 `<root>/.quay/goal-merge-worktrees`）：
  # 复制进来的是【一次进行中的并入】的碎片，prune 掉也只是删掉目标里的陈旧副本（原树在源侧）。与
  # `packages/quay/src/goal-preview.ts` 的 `PREVIEW_SNAPSHOT_SKIP_DIRS` 同名同理。
  "goal-merge-worktrees/**"
  "manager-inbox/**"
  "outer-inbox/**"
  "*-round.jsonl"
  "*-outcome.jsonl"
  "gate-events.jsonl"
  "measure-history.jsonl"
  "checker-cost.jsonl"
  "ci-runs.jsonl"
  "doc-develop-sync.jsonl"
  "*.log"
  "suite-load-*"
  "suite-memory-evidence-*"
)

# Upper bound on the snapshot size (bytes). Measured with `du -sb` over `<worktree>/.quay` (the
# cache class excluded — it is the worktree's own). Over ⇒ exit 3. Unmeasurable ⇒ NOT-EVALUATED.
# ── 口径（⛔ 后人别再误算 —— AC6）─────────────────────────────────────────────────────────────
#   · 体积门 = `du -sb` = **上界**（它问的是「这份快照有多大」，允许假大，不允许假小）。
#   · 节省 = `quota -v` 的 **blocks** = **直接量**（内核记账，与 `du` 的 apparent/allocated 都不是
#     同一个量）。⛔ 报节省必须用它，并扣除同期被 reaper 删掉的 worktree。
#   · ⛔ **不得用 reflink 折扣报节省**：本机 XFS 用户配额对 reflink 副本**按满额计费**（受控实验：
#     200 MiB reflink +204,800 KiB / hardlink +0）。reflink 只省 extent，不省配额；
#     `cp --reflink=auto` 因此既不是「免费复制」也不是「直接量」的证据。
REFRESH_SNAPSHOT_MAX_BYTES=$((512 * 1024 * 1024))
# <<< REFRESH_SNAPSHOT_POLICY

worktree=""
root="${QUAY_MAIN_CHECKOUT:-}"
dry_run=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --root) root="${2:-}"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    *) [ -n "${worktree}" ] && { echo "refresh-worktree-quay: unexpected arg: $1" >&2; exit 2; }
       worktree="${1}"; shift ;;
  esac
done

[ -n "${worktree}" ] || { echo "refresh-worktree-quay: <worktree> is required" >&2; exit 2; }
[ -d "${worktree}" ] || { echo "refresh-worktree-quay: worktree dir not found: ${worktree}" >&2; exit 2; }

# ── Policy helpers ────────────────────────────────────────────────────────────────────────────

# $1 = repo-relative path (`.quay/...`); $2 = mode: `copy` (may this be copied into a snapshot?)
# or `prune` (may a stale worktree copy be deleted?). The `!` cache class answers "no" to both —
# that IS its meaning (never copied, never pruned).
_snapshot_policy_matches() {
  local rel="${1#.quay/}" mode="$2" raw glob
  for raw in "${REFRESH_SNAPSHOT_EXCLUDE[@]}"; do
    if [ "${mode}" = "prune" ] && [ "${raw:0:1}" = "!" ]; then continue; fi
    glob="${raw#!}"
    # Unquoted ${glob} in a case pattern = shell glob match (`*` also crosses `/`). Deliberately the
    # same shape as a git pathspec without `:(glob)`, so the enumeration-side and the per-path-side
    # of this policy cannot disagree.
    case "${rel}" in ${glob}) return 0 ;; esac
    # A `dir/**` glob means the whole tree, DIRECTORY INCLUDED: git only ever enumerates FILES, so
    # the trailing-slash form only matters where a directory itself is tested (the size measure's
    # top-level walk) — without it `node-compile-cache/**` failed to match `node-compile-cache` and
    # the worktree's own 700M cache was counted as snapshot bytes (caught by AC1b).
    case "${rel}/" in ${glob}) return 0 ;; esac
  done
  return 1
}

# $1 = repo-relative DIRECTORY path: does any declared glob live BELOW it? The size measure needs this
# to know when it must descend instead of taking a directory's `du -sb` as one lump: `reports/**` holds
# a CACHE-class child (`!reports/model-shards/**`) that is the worktree's own and must NOT be counted.
# A top-level `du` of `reports` would fold the worktree's own model-shards into the snapshot reading —
# the exact accounting error the `!` class exists to prevent.
_snapshot_policy_has_descendant() {
  local rel="${1#.quay/}" raw glob
  for raw in "${REFRESH_SNAPSHOT_EXCLUDE[@]}"; do
    glob="${raw#!}"
    case "${glob}" in "${rel%/}"/*) return 0 ;; esac
  done
  return 1
}

# The pathspec excludes are DERIVED from the declaration: excluded paths are never enumerated.
# That is what keeps the enumeration cheap (the pre-policy script hard-coded exactly one such
# exclude for node-compile-cache, because enumerating 346K+ cache files cost ~23 s per invocation).
_snapshot_pathspec_excludes=()
for _raw in "${REFRESH_SNAPSHOT_EXCLUDE[@]}"; do
  _snapshot_pathspec_excludes+=(":(exclude).quay/${_raw#!}")
done
# The PRUNE pass enumerates the worktree's ignored paths and needs to SEE the excluded ones (they are
# exactly what it deletes) — except the cache class, which it never touches and which is expensive to
# walk. So it gets only the `!`-class excludes, not the whole declaration.
_snapshot_prune_pathspec_excludes=()
for _raw in "${REFRESH_SNAPSHOT_EXCLUDE[@]}"; do
  [ "${_raw:0:1}" = "!" ] || continue
  _snapshot_prune_pathspec_excludes+=(":(exclude).quay/${_raw#!}")
done

# Resolve the main checkout: --root / QUAY_MAIN_CHECKOUT / git-derived.
# The git-derived form is ORDER-INDEPENDENT: the main checkout is the parent of the repo's shared
# `.git` dir (`git rev-parse --git-common-dir`), NOT the first `git worktree list` entry — the list
# order is not guaranteed to place the main working tree first (a linked/detached worktree can be
# listed before it). gap-refresh-worktree-quay-main-derive.
if [ -z "${root}" ]; then
  # git >= 2.31: --path-format=absolute gives an absolute common-dir; older git returns a path
  # relative to ${worktree}, which we resolve against it.
  _common_dir="$(git -C "${worktree}" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)"
  if [ -z "${_common_dir}" ]; then
    _common_dir="$(git -C "${worktree}" rev-parse --git-common-dir 2>/dev/null)"
    case "${_common_dir}" in
      /*) ;;
      *) [ -n "${_common_dir}" ] && _common_dir="${worktree}/${_common_dir}" ;;
    esac
  fi
  if [ -n "${_common_dir}" ]; then
    root="$(cd "$(dirname "${_common_dir}")" 2>/dev/null && pwd -P)"
  fi
fi
[ -n "${root}" ] || { echo "refresh-worktree-quay: cannot resolve main checkout for ${worktree}" >&2; exit 2; }

# Linked-worktree guard: when the worktree IS the main checkout, there is nothing to refresh
# (a main-checkout run already reads its own live .quay/).
if [ "$(cd "${worktree}" && pwd -P)" = "$(cd "${root}" && pwd -P)" ]; then
  echo "refresh-worktree-quay: ${worktree} is the main checkout — no-op" >&2
  exit 0
fi
[ -d "${root}/.quay" ] || { echo "refresh-worktree-quay: main checkout has no .quay/ (${root}) — nothing to refresh" >&2; exit 0; }

if [ "${dry_run}" -eq 1 ]; then
  echo "refresh-worktree-quay: [dry-run] would copy ${root}/.quay -> ${worktree}/.quay (current state only; ${#REFRESH_SNAPSHOT_EXCLUDE[@]} policy exclude(s) declared; bound ${REFRESH_SNAPSHOT_MAX_BYTES} bytes)" >&2
  exit 0
fi

# ── Prune stale copies the policy no longer allows (migration for pre-policy worktrees) ───────
mkdir -p "${worktree}/.quay"
pruned=0
if [ -d "${worktree}/.quay" ]; then
  # ONLY gitignored/untracked paths are candidates. The snapshot's INPUT class is exactly
  # `git ls-files --others --ignored` (see the copy loop) — a TRACKED `.quay` carrier belongs to the
  # checkout, not to the snapshot, and deleting it would dirty the worktree and change what the
  # suite reads (caught for real: `.quay/ac-devci-ac4-carrier-written-by-round.jsonl` is tracked and
  # matches `*-round.jsonl`). Enumerating through git also skips the cache class for free (the
  # pathspec excludes are the same ones the copy loop derives).
  _stale=()
  while IFS= read -r _rel; do
    [ -n "${_rel}" ] || continue
    _snapshot_policy_matches "${_rel}" prune && _stale+=("${worktree}/${_rel}")
  done < <(git -C "${worktree}" -c core.quotepath=false ls-files --others --ignored --exclude-standard -- .quay/ "${_snapshot_prune_pathspec_excludes[@]}" 2>/dev/null)
  if [ "${#_stale[@]}" -gt 0 ]; then
    pruned="${#_stale[@]}"
    printf '%s\0' "${_stale[@]}" | xargs -0 -r rm -rf --
    # Directories that existed only to hold an excluded carrier (manager-inbox/, …) — drop the ones
    # the deletion emptied. Driven off the deleted paths, not a second full-tree walk.
    _stale_dirs=()
    for _p in "${_stale[@]}"; do _stale_dirs+=("${_p%/*}"); done
    printf '%s\0' "${_stale_dirs[@]}" | xargs -0 -r rmdir 2>/dev/null || true
  fi
fi

# ── Copy current state ────────────────────────────────────────────────────────────────────────
# `--reflink=auto` where the local cp supports it: on a reflink-capable FS (XFS with reflink=1 —
# verified on this host 2026-11-06) copies share extents, so bytes stay on the main side; elsewhere
# cp silently falls back to a real copy. Probed once so a non-GNU cp cannot turn every file into an
# error.
_cp_args=(-p)
if cp --reflink=auto --help >/dev/null 2>&1; then
  _cp_args=(-p --reflink=auto)
fi

copied=0
skipped=0
while IFS= read -r rel; do
  # The decision is the DECLARATION, not a case list: a new carrier is copied automatically and
  # only the declared exclusions are skipped. (Supersedes the interim hotfix bb23e77a1, which
  # hard-coded two driver ledgers in this loop and left gate-events / verification-round /
  # measure-history copied for want of the coverage this task adds — AC1-AC4 in
  # plugin/test/refresh-worktree-quay.test.mjs now pin the whole class.)
  if _snapshot_policy_matches "${rel}" copy; then
    skipped=$((skipped + 1)); continue
  fi
  mkdir -p "${worktree}/$(dirname "${rel}")"
  cp "${_cp_args[@]}" "${root}/${rel}" "${worktree}/${rel}" && copied=$((copied + 1)) || true
done < <(git -C "${root}" -c core.quotepath=false ls-files --others --ignored --exclude-standard -- .quay/ "${_snapshot_pathspec_excludes[@]}" 2>/dev/null)

echo "refresh-worktree-quay: copied ${copied} file(s) (${skipped} excluded by snapshot policy, ${pruned} stale pruned) from ${root}/.quay into ${worktree}/.quay" >&2

# ── Snapshot size bound (three-state: within / over / NOT-EVALUATED) ─────────────────────────
# Sums the worktree `.quay/` tree, skipping anything the policy excludes — the worktree's own
# NODE_COMPILE_CACHE is legitimately multi-GB after a suite run and is not part of "the snapshot".
# DESCENT: a directory is taken as ONE `du -sb` lump UNLESS the declaration places a glob below it
# (`_snapshot_policy_has_descendant`) — `reports/` carries the cache-class `reports/model-shards/**`,
# so it must be split, or the worktree's OWN shards would be counted as snapshot bytes (硬规则 4c:
# the quantity has to survive every intermediate layer it passes through).
# 口径钉死（AC6 / 硬规则 4 推论）：体积门用 `du -sb` = 上界；`quota -v` 的 blocks 才是直接量；
# ⛔ 不得用 reflink 折扣报节省 —— 本机 XFS 用户配额对 reflink 副本按满额计费（受控实验：200 MiB
# reflink +204,800 KiB / hardlink +0，见 plugin/test/refresh-worktree-quay.test.mjs 的 AC6 臂）。
_snapshot_bytes=0
_snapshot_measurable=1
_snapshot_measure_depth=0
_measure_dir() {
  local _dir="$1" _du_out _bytes _path _rel
  _du_out="$(du -sb -- "${_dir}"/* "${_dir}"/.[!.]* 2>/dev/null)"
  if [ -z "${_du_out}" ]; then
    # Empty output at the TOP level = `du` could not read the snapshot at all ⇒ NOT-EVALUATED (the
    # historical three-state contract, pinned by AC4's `du` shim). An empty NESTED directory is just
    # an empty directory (0 bytes), not a failed measurement.
    [ "${_snapshot_measure_depth}" -gt 0 ] || _snapshot_measurable=0
    return 0
  fi
  _snapshot_measure_depth=$((_snapshot_measure_depth + 1))
  while IFS=$'\t' read -r _bytes _path; do
    case "${_bytes}" in ''|*[!0-9]*) _snapshot_measurable=0; continue ;; esac
    [ -n "${_path}" ] || continue
    _rel="${_path#"${worktree}/"}"
    # Anything the policy excludes and that is STILL in the worktree is the cache class (the copy
    # loop wrote none of the others and the prune pass deleted the stale ones) — it belongs to the
    # worktree, not to the snapshot, so it is not counted.
    if _snapshot_policy_matches "${_rel}" copy; then continue; fi
    if [ -d "${_path}" ] && _snapshot_policy_has_descendant "${_rel}"; then
      _measure_dir "${_path}"
      continue
    fi
    _snapshot_bytes=$(( _snapshot_bytes + _bytes ))
  done <<< "${_du_out}"
  _snapshot_measure_depth=$((_snapshot_measure_depth - 1))
}
if command -v du >/dev/null 2>&1; then
  _measure_dir "${worktree}/.quay"
else
  _snapshot_measurable=0
fi

if [ "${_snapshot_measurable}" -eq 1 ] && [ -n "${_snapshot_bytes}" ]; then
  if [ "${_snapshot_bytes}" -gt "${REFRESH_SNAPSHOT_MAX_BYTES}" ]; then
    echo "refresh-worktree-quay: SNAPSHOT OVER BOUND — ${_snapshot_bytes} bytes > REFRESH_SNAPSHOT_MAX_BYTES=${REFRESH_SNAPSHOT_MAX_BYTES}" >&2
    echo "refresh-worktree-quay: a carrier that is NOT in REFRESH_SNAPSHOT_EXCLUDE is inflating this snapshot — declare it (or shrink it) in the policy block at the top of this script" >&2
    exit 3
  fi
  echo "refresh-worktree-quay: snapshot-size ${_snapshot_bytes} bytes (bound ${REFRESH_SNAPSHOT_MAX_BYTES}) — within bound" >&2
else
  echo "refresh-worktree-quay: snapshot-size NOT-EVALUATED — could not measure ${worktree}/.quay (du missing or unreadable); the size bound was NOT enforced this run" >&2
fi
exit 0
