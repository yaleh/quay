#!/usr/bin/env bash
# suite-slot-lib.sh — bash 侧 suite 槽路径唯一实现 (单一定义点, gap-suite-concurrency-ff-gate-and-slot-ssot).
#
# THE DEFECT THIS CLOSES: scripts/test.sh 的 single-flight 锁曾【写死】两个槽文件 (FULL_SUITE_LOCK_0/_1,
# 注释断言「slot count IS the QUAY_MAX_CONCURRENT_SUITES knob」而实现没有 — 硬规则③b)。槽数由 S 生成
# (S=1 ⇒ 仅 `.0`, S=3 ⇒ `.0/.1/.2`), FD 动态分配, 不再写死两个。
#
# This file is the bash-side canonical for "the suite lock slots", sourced by scripts/test.sh ONLY
# (fan-in-ff-merge.sh NO LONGER reads any suite lock — it reads the task's own suite capture instead,
# AC1). The TS side has its own canonical (plugin/scripts/suite-lock-slots.ts, read by
# full-suite-runner.ts / worktree-process-reaper.ts); the behavioral invariant
# (plugin/scripts/suite-slot-ssot-check.ts + plugin/test) verifies the two agree.
#
# SEAM SYMMETRY (gap-suite-lock-slot-seam-asymmetry): the TS canonical suiteLockSlotCount() reads the
# SAME precedence as this file — RESOURCE_GATE_CONCURRENT_SUITES (the deterministic test seam) FIRST,
# then `<base>.concurrency` (the scalar file — gap-suite-concurrency-env-to-file-fresh-read: env is
# forked once per process, a file is re-read by the next detached suite process without a restart),
# then 旋钮② QUAY_MAX_CONCURRENT_SUITES, then the 1 default, with empty-string-as-unset (`:-`) on both.
# The two canons therefore agree under ANY env AND any `.concurrency` file, including a test seam (they
# could only drift if one side's semantics changed independently — exactly what suite-slot-ssot-check
# I4 detects). Both read the file RAW (bash `[ -f "$f" ] && cat "$f"`, TS `fs.existsSync &&
# fs.readFileSync(...).trim()`), so I4 stays an honest dual-implementation cross-check (故意双实现算同
# 一个数 — 不引入 YAML 依赖, 不让 bash 转调 node).
#
# Functions:
#   suite_slot_resolution — the ONE reading of S INCLUDING its source:
#                          `S=<n> source=<seam|file|knob|default> base=<path>`.
#                          S = RESOURCE_GATE_CONCURRENT_SUITES (test seam) → `<base>.concurrency`
#                          (scalar file next to the lock base, fresh-read) → QUAY_MAX_CONCURRENT_SUITES
#                          (旋钮②) → 1. "Which source won" is part of the reading because the three
#                          consumers (this bash canonical, suite-lock-slots.ts, resource-gate.sh) must be
#                          comparable WITHOUT re-deriving the precedence (gap-fanin-suite-two-slot-canary
#                          AC1: a bare number cannot tell "read the file" from "fell through to 1").
#   suite_slot_count     — echo ONLY the number (suite_slot_resolution's `S=` value). Optional first arg
#                          = the lock base (used for the file read); when omitted the base is resolved by
#                          suite_slot_base (FULL_SUITE_LOCK_FILE env → git-common-dir → .git).
#   suite_slot_base      — echo the lock-base path, resolved the SAME way as TS suiteLockBase().
#   suite_slot_paths     — echo the S slot paths for a base (`${base}.0`..`${base}.S-1`), one per line.
#   suite_slot_own_fds   — echo the real paths of the slot files THIS process tree already holds open
#                          (see the function's header: bash `exec {fd}>` FDs are inherited by children).
#   suite_slot_admission — the suite-slot admission reading:
#                          `S=.. source=.. base=.. held=<other holders> own=<held by this tree>
#                           free=<free slots> verdict=<GO|WAIT>`.
#
# The slot paths generate the digit via a loop variable — a `full-suite.lock.<digit>` literal never
# appears here (the SSoT checker greps for that shape and must find ZERO hits outside the loops).

# shellcheck disable=SC2317  # sourced functions are not "unused"
suite_slot_base() {
  # The lock BASE = `<git-common-dir>/full-suite.lock` — the SAME resolution as the TS canonical
  # suiteLockBase(): FULL_SUITE_LOCK_FILE env override → `git -C <root> rev-parse --git-common-dir` (the
  # SHARED dir every worktree of this repo contends on) → `<root>/.git`. `root` defaults to $PWD (the
  # gate / I4 checker call it with no arg). A RELATIVE git-common-dir (a linked worktree returns e.g.
  # `../../.git`) is anchored at `root`, matching TS `path.resolve(root, commonDir)`.
  local root="${1:-$PWD}" d
  if [ -n "${FULL_SUITE_LOCK_FILE:-}" ]; then printf '%s\n' "${FULL_SUITE_LOCK_FILE}"; return; fi
  d="$(git -C "$root" rev-parse --git-common-dir 2>/dev/null || true)"
  [ -z "$d" ] && d=".git"
  case "$d" in
    /*) printf '%s/full-suite.lock\n' "${d%/}" ;;
    *) printf '%s/%s/full-suite.lock\n' "$root" "$d" ;;
  esac
}

# shellcheck disable=SC2317
suite_slot_resolution() {
  # `${1:-}` not `$1` — the no-arg call runs under test.sh's `set -u`, where a bare `$1` is unbound.
  local base="${1:-}" file="" s fv src="default" val="1"
  if [ -n "$base" ]; then
    file="${base}.concurrency"
  else
    base="$(suite_slot_base)"
    file="${base}.concurrency"
  fi

  # ① test seam env (deterministic tests; empty-string-as-unset, invalid falls through)
  s="${RESOURCE_GATE_CONCURRENT_SUITES:-}"
  case "$s" in
    ''|*[!0-9]*) : ;;
    *) if [ "$s" -ge 1 ]; then src="seam"; val="$s"; fi ;;
  esac

  # ② `.concurrency` scalar file next to the lock base — RAW read, fresh every call (no restart for the
  # next detached suite process to pick up a new S). Non-numeric / empty falls through.
  if [ "$src" = "default" ] && [ -f "$file" ]; then
    fv="$(cat "$file" 2>/dev/null || true)"
    fv="${fv#"${fv%%[![:space:]]*}"}"   # strip leading whitespace (matches TS .trim())
    fv="${fv%"${fv##*[![:space:]]}"}"   # strip trailing whitespace
    case "$fv" in
      ''|*[!0-9]*) : ;;
      *) if [ "$fv" -ge 1 ]; then src="file"; val="$fv"; fi ;;
    esac
  fi

  # ③ env 旋钮② (transition period — the file has priority over it)
  if [ "$src" = "default" ]; then
    s="${QUAY_MAX_CONCURRENT_SUITES:-}"
    case "$s" in
      ''|*[!0-9]*) : ;;
      *) if [ "$s" -ge 1 ]; then src="knob"; val="$s"; fi ;;
    esac
  fi

  # default: single-suite baseline (S=1, gap-fan-in-workflow-lock-and-S1 — 0/negative/non-numeric above
  # all fail open here). `source=default` is a DISTINCT reading from all three real sources (硬规则 3b:
  # "no source supplied" must not be indistinguishable from "a source said 1").
  printf 'S=%s source=%s base=%s\n' "$val" "$src" "$base"
}

# shellcheck disable=SC2317
suite_slot_count() {
  local r
  r="$(suite_slot_resolution "${1:-}")"
  r="${r#S=}"
  printf '%s\n' "${r%% *}"
}

# shellcheck disable=SC2317
suite_slot_paths() {
  local base="$1" count i
  count="$(suite_slot_count "$base")"   # pass the base so the `.concurrency` file read uses it
  i=0
  while [ "$i" -lt "$count" ]; do
    printf '%s\n' "${base}.${i}"
    i=$((i + 1))
  done
}

# suite_slot_own_fds — the real paths of the slot files THIS PROCESS TREE already holds open.
# WHY this works (no PID/ownership protocol needed): bash's `exec {fd}>"<slot>"` FDs are inherited by
# children and are NOT close-on-exec — the hold-watchdog below RELIES on exactly that (it releases the
# inherited FD). So a child process (the resource gate, spawned by scripts/test.sh AFTER the slot is
# acquired) sees the caller's held slot in its own `/proc/self/fd`. "held by me" is therefore a READ,
# and a slot held by ANOTHER suite is what is left after subtracting it — the admission reading below
# must never count the caller's own slot (else a suite that has already acquired a slot would refuse
# ITSELF when S=1).
# WHOLE ancestor chain, not self + one ancestor. Why the depth matters (the 2026-12-14 fan-in outage):
# a DIRECT parent is not enough, because an intermediate process may CLOSE the inherited fd for its
# children — node (libuv's spawn) passes only the configured stdio fds, so it drops every other
# inherited fd. The production suite chain is therefore:
#   suite-driver's slot-holder bash (opens + flock's the slot, `exec`s the runner)
#     → node full-suite-runner.ts        (HOLDS the fd — `exec` preserved it)
#       → bash scripts/test.sh           (fd ALREADY GONE: node's spawn closed it)
#         → bash resource-gate.sh        (this probe: no fd)
# With `self + ONE ancestor` the holder was invisible ⇒ own=0, and the driver's OWN held slot was
# counted as `held` ⇒ at S=1 free=0 ⇒ verdict=WAIT ⇒ the suite never started (0/1160 files, twice).
# The reading is "slots held by THIS process tree", so the tree is the bound — no magic depth constant
# (硬规则 4): walk PPid up to init (pid 1), which terminates because the chain is finite and acyclic.
# shellcheck disable=SC2317
suite_slot_own_fds() {
  local p="$$" f t
  # The caller's DECLARED slot first (scripts/test.sh exports it right after a successful acquire):
  # belt-and-suspenders for a wrapper that execs with a closed fd table. Absent ⇒ nothing added.
  if [ -n "${QUAY_SUITE_OWN_SLOT:-}" ]; then
    printf '%s\n' "${QUAY_SUITE_OWN_SLOT}"
  fi
  while [ -n "${p:-}" ] && [ "${p}" -gt 1 ] 2>/dev/null; do
    for f in /proc/"${p}"/fd/*; do
      [ -e "${f}" ] || continue
      t="$(readlink -f "${f}" 2>/dev/null || true)"
      [ -n "${t}" ] && printf '%s\n' "${t}"
    done
    p="$(awk '/^PPid:/{print $2; exit}' /proc/"${p}"/status 2>/dev/null || true)"
  done
}

# suite_slot_admission [base] — the suite-slot ADMISSION reading (gap-fanin-suite-two-slot-canary AC1/AC4):
#   `S=<n> source=<...> base=<path> held=<other suites> own=<this tree> free=<free slots> verdict=GO|WAIT`
# `held` counts slots that are LOCKED and NOT held by this process tree (probe: `flock -n` on a fresh fd
# fails); `own` counts locked slots this tree holds (subtracted so a suite that already took its slot
# does not refuse itself); `free` = S − held − own = the slots a NEW caller could take. ⛔ The verdict is
# `own >= 1 || free >= 1`: a caller that ALREADY holds a slot is admitted by definition (it is one of the
# S suites), while a caller holding none is refused exactly when no slot is free (the (S+1)-th suite).
# A slot FILE that does not exist yet is free (a never-used lock base must not fabricate a holder) —
# same rule as suite-lock-slots.ts probeLockHeld. READ-ONLY: never acquires a slot (the probe's lock is
# released when flock(1) exits).
# shellcheck disable=SC2317
suite_slot_admission() {
  local base="${1:-$(suite_slot_base)}" res count source slot slot_real own_set=" " held=0 own=0 free
  res="$(suite_slot_resolution "$base")"
  count="${res#S=}"; count="${count%% *}"
  source="${res#* source=}"; source="${source%% *}"
  while IFS= read -r _sf; do own_set="${own_set}${_sf} "; done < <(suite_slot_own_fds)
  while IFS= read -r slot; do
    slot_real="$(readlink -f "${slot}" 2>/dev/null || printf '%s' "${slot}")"
    # A missing parent dir = the base was never used ⇒ free (flock cannot probe a nonexistent path).
    [ -d "$(dirname "${slot_real}")" ] || continue
    if flock -n "${slot_real}" true 2>/dev/null; then continue; fi
    case "${own_set}" in
      *" ${slot_real} "*) own=$((own + 1)) ;;
      *) held=$((held + 1)) ;;
    esac
  done < <(suite_slot_paths "$base")
  free=$((count - held - own))
  if [ "${free}" -lt 0 ]; then free=0; fi
  printf 'S=%s source=%s base=%s held=%s own=%s free=%s verdict=%s\n' \
    "${count}" "${source}" "${base}" "${held}" "${own}" "${free}" \
    "$([ "${own}" -ge 1 ] || [ "${free}" -ge 1 ] && echo GO || echo WAIT)"
}

# spawn_suite_lock_hold_watchdog — spawn the hold-cap watchdog (gap-suite-lock-starvation-long-
# validation-hold AC1). Args: <held-fd> <flag-file> <main-pid> <hold-max-s> [timer-cut] [slot-path].
# The watchdog runs as a child of the lock-HOLDING process (⛔ not an outside worker-driver kill): it
# polls the flag file each 1s and (a) exits promptly when the holder releases normally (flag removed),
# (b) releases the slot immediately if the holder died without releasing (crash-autorelease, ≤1s delay —
# the inherited FD shares the same open-file-description lock), or (c) after <hold-max-s> seconds of the
# holder STILL holding, releases the slot + emits a fail-loud `lock_hold_exceeded=1` marker (never
# silent). Path (c) is the long-validation YIELD and fires ONLY when `timer-cut` is "1" (the default,
# used by the SUITE lock — its cap is the 5.2h validation run). Pass `timer-cut=0` for the fan-in
# lock (gap-full-suite-lock-hold-watchdog-threshold-shorter-than-fan-in): its hold = merge→suite→ff,
# which legitimately exceeds any fixed timer, so path (c) must never cut it — dead-holder release (b) is
# the only guard (a crash closes the flock fd; a hung suite is SIGKILL'd by the runner's silence
# watchdog, which ends the fan-in ⇒ the lock is released). The cap yields the SLOT — the long suite keeps
# running; it accepts the contention risk of a (S+1)-th suite joining rather than serializing the whole
# repo behind its re-check.
# gap-suite-lane-budget-structural-guarantee-broken-buckets-no-lock (漏口②): the cap must ALSO yield
# the LANE, not just the slot — when <slot-path> is given, the watchdog writes `<slot-path>.yielded`
# (content = <main-pid>) so the joining suite's lane formula counts this still-running-but-slot-less
# suite in its divisor (no more「只让槽不让 lane」double oversubscription). The marker is removed by
# full_suite_lock_release on a normal exit; a crash leaves a dead-pid marker that the reader ignores
# (pid-liveness self-cleanup, no leak).
# shellcheck disable=SC2317
spawn_suite_lock_hold_watchdog() {
  local _fd="$1" _flag="$2" _main_pid="$3" _max_s="$4" _timer_cut="${5:-1}" _slot_path="${6:-}"
  (
    if [ "${_timer_cut}" != "1" ]; then
      # Dead-holder-only mode (fan-in lock): poll for (a) normal release or (b) crash, but
      # NEVER time a live holder out — path (c) is disabled (the fan-in hold = merge→suite→ff outlives
      # any fixed timer; cutting it mid-suite makes the ff run lock-less, re-exposing ff-race).
      while :; do
        sleep 1
        [ -e "${_flag}" ] || exit 0
        kill -0 "${_main_pid}" 2>/dev/null || { flock -u "${_fd}" 2>/dev/null || true; rm -f "${_flag}"; exit 0; }
      done
    fi
    _w_remaining="${_max_s}"
    while [ "${_w_remaining}" -gt 0 ]; do
      sleep 1
      [ -e "${_flag}" ] || exit 0
      kill -0 "${_main_pid}" 2>/dev/null || { flock -u "${_fd}" 2>/dev/null || true; rm -f "${_flag}"; exit 0; }
      _w_remaining=$((_w_remaining - 1))
    done
    if [ -e "${_flag}" ]; then
      flock -u "${_fd}" 2>/dev/null || true
      rm -f "${_flag}"
      if [ -n "${_slot_path:-}" ]; then
        printf '%s' "${_main_pid}" > "${_slot_path}.yielded" 2>/dev/null || true
      fi
      echo "__OVERHEAD__ lock_hold_exceeded=1" >&2
      echo "suite-lock-hold-watchdog: LOCK-HOLD-EXCEEDED — released full-suite slot + lane after ${_max_s}s (long-validation yield, fail-loud)" >&2
    fi
  ) >/dev/null &  # ⛔ stdout→/dev/null: the watchdog's inherited stdout would otherwise hold the caller's
                  # command-substitution pipe open and block `$(spawn_suite_lock_hold_watchdog …)` for the
                  # FULL T seconds (实测 T=3 ⇒ 3.02s block) — the fail-loud markers are on STDERR, unaffected.
  echo "$!"
}
