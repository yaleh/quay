#!/usr/bin/env bash
# checker-cost-lib.sh — the criterion-cost RECORDING wrapper for the bash static-check path.
# Task: gap-no-criterion-records-its-own-cost-checker-cost-jsonl
#
# Source this file (after repo_root is known), then wrap a criterion execution with:
#   run_checker <name> <cmd...>
# e.g. run_checker "it0-split-or-commit" bash "${repo_root}/plugin/scripts/it0-split-or-commit-check.sh" "${repo_root}"
#
# run_checker TIMES the command, appends ONE `{name, ms, n, load, at, verdict}` line to
# .quay/checker-cost.jsonl (PURE APPEND, ZERO JUDGMENT — no threshold, no flag), and returns the
# command's exit code (so a failing checker still aborts the suite under `set -e`, unchanged).
#
# The JSONL shape is the SAME as plugin/scripts/checker-cost.ts + the inlined gate recorder in
# packages/quay/src/gate/engine.ts — pinned by plugin/test/checker-cost.test.mjs.
#
# Env seams:
#   CHECKER_COST_FILE  — override the .quay/checker-cost.jsonl path (hermetic tests).
#   CHECKER_COST_N     — override the recorded n (default 1; ready-pool-check self-records real n).
#   CHECKER_COST_LOAD_OVERRIDE — record this load instead of reading /proc/loadavg (AC2 fixture).

# ── NOT-EVALUATED third state (gap-not-evaluated-harness-third-state) ────────────────────────────────
# A criterion that CANNOT evaluate its input must not be conflated with either a PASS (exit 0) or a
# RED (fail-closed) — hard rule 3b ("读不懂输入时不得返回与合格同形的值"). The checker convention is
# exit 3 = NOT-EVALUATED (exit 0 = PASS, 1 = RED, 2 = usage/env error). run_checker recognizes exit 3
# as a THIRD state: it is NOT fail-closed (never aborts the suite, never emits STATIC_CHECK_FAILED) and
# NOT a plain pass (surfaced as `STATIC_CHECK_NOT_EVALUATED: <name>`, counted separately).
RUN_CHECKER_EXIT_NOT_EVALUATED=3

# ── CI-scope declarations: the DECLARED vs UNDECLARED NOT-EVALUATED split ────────────────────────────
# (tasks/gap-ci-unevaluable-guarders-input-or-exemption)
# A checker can be structurally un-evaluable on a clean checkout (CI) BY DESIGN — e.g.
# `gate-event-coverage-check` reads a gitignored production carrier that a `git clone` never has. Before
# this split its exit 3 printed `STATIC_CHECK_NOT_EVALUATED: <name>` on EVERY CI run, in every reader's
# log, and nobody could tell it apart from a checker that ran and passed (硬规则 9). The declaration
# surface is a NAMED, greppable, machine-read file — `plugin/scripts/static-gate-ci-scope.txt` — so:
#   · DECLARED + exit 3 ⇒ NO per-item `STATIC_CHECK_NOT_EVALUATED:` line; the checker is listed in this
#     run's not-evaluated list (`STATIC_GATE_NOT_EVALUATED_THIS_RUN: …`, still on stderr, still in the
#     suite log ⇒ auditable, ⛔ not deleted);
#   · UNDECLARED + exit 3 ⇒ the original per-item line, unchanged. ⇒ Registering is the ONLY way to
#     quiet one, and it costs a reviewable line with a why + an executor. ⛔ NOT a silencer (AC3).
# `CHECKER_CI_SCOPE_FILE` overrides the path (hermetic tests) — same seam convention as CHECKER_COST_FILE.
_checker_ci_scope_file() {
  if [ -n "${CHECKER_CI_SCOPE_FILE:-}" ]; then
    printf '%s' "${CHECKER_CI_SCOPE_FILE}"
    return 0
  fi
  local _lib_dir
  _lib_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  printf '%s/static-gate-ci-scope.txt' "${_lib_dir}"
}

# Look a checker up in the declaration surface. Prints `<ciScope>|<why>|<executor>` when declared;
# prints NOTHING when undeclared OR when the surface is unreadable ⇒ the caller then treats it as
# UNDECLARED (fail-loud: the original per-item line still prints, which is the safe direction for a
# missing declaration table — ⛔ an unreadable surface must never become a universal silencer).
_checker_ci_scope_of() {
  local _name="$1" _file _line _n _scope _why _exec
  _file="$(_checker_ci_scope_file)"
  [ -f "$_file" ] || return 0
  while IFS='|' read -r _n _scope _why _exec; do
    case "${_n}" in ''|'#'*) continue ;; esac
    if [ "${_n}" = "${_name}" ]; then
      printf '%s|%s|%s' "${_scope}" "${_why}" "${_exec}"
      return 0
    fi
  done < "${_file}"
  return 0
}

# Print the DECLARED set — the "已布防清单" derived MECHANICALLY from the declaration surface (not from a
# reader's memory, not from what happened to fire this run). One machine line per declaration.
static_ci_scope_dump() {
  local _file _n _scope _why _exec _count=0
  _file="$(_checker_ci_scope_file)"
  if [ ! -f "$_file" ]; then
    echo "STATIC_GATE_CI_SCOPE_SURFACE: unreadable (${_file}) — no checker is declared ciScope=not-applicable, so every exit-3 checker will print STATIC_CHECK_NOT_EVALUATED (fail-loud)" >&2
    return 0
  fi
  while IFS='|' read -r _n _scope _why _exec; do
    case "${_n}" in ''|'#'*) continue ;; esac
    _count=$((_count + 1))
    echo "STATIC_GATE_CI_SCOPE_DECLARED: ${_n} ciScope=${_scope}" >&2
  done < "${_file}"
  echo "STATIC_GATE_CI_SCOPE_SURFACE: ${_count} declaration(s) read from ${_file}" >&2
}

# ── static-check concurrency: the ONE derivation (gap-checker-mutation-fanout-bound) ────────────────
# `nproc` is NOT the constraint the static phase runs under. Direct evidence (2026-12-14, CI run
# 49217579578, `gh run view --log`):
#   checker-cost-lib.sh: fork: retry: Resource temporarily unavailable
#   checker-mutation-cases/dispatch-record-fingerprint-reason-check.sh: line 36: 20288 Aborted (core dumped) node …
# At `_run_par_max = nproc` (128 on the runner) the static phase opened every checker at once; each
# slot expands to a process SUBTREE (checker-mutation-check.ts fans its 89 cases out again), and the
# CI container's process/memory envelope (`.github/runner/gh-runner-quay.service`) ran out of fork
# headroom. The cap must come from a quantity that actually bounds this layer:
#
#   1. STATIC_CHECK_CONCURRENCY (numeric) — an explicitly DECLARED cap. CI pins it to the SAME
#      budget as its `--test-concurrency=16` (see .github/workflows/ci.yml: 16 main + 4 serial +
#      4 lowconc = the 24-worker host share of docs/operations/host-budget.md). A declared constant
#      with its reason recorded at the point of use is policy, not a machine-spec literal
#      (硬规则 4 推论二).
#   2. else the cgroup's FINITE envelopes — `pids.max` (process count) and/or `memory.max`
#      (resident memory) — minus what is already in use, divided by the MEASURED per-slot envelope
#      below; the smaller available cap wins. This is the quantity fork()/the OOM killer enforce.
#   3. else the machine's own `MemTotal` (/proc/meminfo) as the memory envelope — still a memory
#      budget, never a core count.
# ⛔ No arm reads `nproc`: on the shared 128-vCPU / 246 GB host it is the size of a machine that
#    carries the whole fleet, not this project's quota (docs/operations/host-budget.md). ⛔ The
#    shell lib also spawns no interpreter to derive this (it is the census's "shell as glue"
#    surface); arm 3 is a plain /proc read.
#
# MEASURED per-slot envelope (this host, 2026-12-14, `STATIC_CHECK_CONCURRENCY=8 bash
# scripts/test.sh --static-checks`, cmdline-scoped `ps` sampling every 200 ms):
#   peak node processes = 17 for 8 slots (≈2.1 procs/slot — the inner case pool is the amplifier)
#   peak summed node RSS = 2,274,772 KiB (≈278 MiB/slot); peak single node RSS = 681,628 KiB
# The constants below are those readings rounded UP (conservative direction); they are per-slot
# PHYSICAL envelopes, not concurrency values, so they do not describe any host's core count.
STATIC_CHECK_PROCS_PER_SLOT="${STATIC_CHECK_PROCS_PER_SLOT:-3}"
STATIC_CHECK_BYTES_PER_SLOT="${STATIC_CHECK_BYTES_PER_SLOT:-536870912}"

# Read a cgroup numeric file. Prints nothing when unreadable or `max` — 缺值 ≠ 0 (硬规则 6).
_cg_num() {
  local _v
  _v="$(cat "$1" 2>/dev/null)" || return 0
  case "$_v" in ""|max) return 0 ;; esac
  case "$_v" in *[!0-9]*) return 0 ;; esac
  printf '%s\n' "$_v"
}

# static_check_concurrency_basis — the read-only derivation. Prints `_run_par_max=<n>`, `basis=<…>`
# and the basis's OWN readings (so "which quantity, and what did it read" is one command, AC1).
# Exit 0 = evaluable; exit 3 = NOT-EVALUATED — the rows then name why, and nothing falls back to
# `nproc` silently (硬规则 3b).
static_check_concurrency_basis() {
  local _env_raw="${STATIC_CHECK_CONCURRENCY:-}"
  if [ -n "$_env_raw" ] && printf '%s' "$_env_raw" | grep -Eq '^[0-9]+$' && [ "$_env_raw" -ge 1 ]; then
    printf '_run_par_max=%s\nbasis=env:STATIC_CHECK_CONCURRENCY\nSTATIC_CHECK_CONCURRENCY=%s\n' "$_env_raw" "$_env_raw"
    return 0
  fi
  local _cg_dir _pids_max _pids_cur _mem_max _mem_cur _proc_cap _mem_cap _cap
  _cg_dir="/sys/fs/cgroup$(awk -F: '$1=="0" && $2=="" {print $3; exit}' /proc/self/cgroup 2>/dev/null)"
  _pids_max="$(_cg_num "${_cg_dir}/pids.max")"
  _pids_cur="$(_cg_num "${_cg_dir}/pids.current")"
  _mem_max="$(_cg_num "${_cg_dir}/memory.max")"
  _mem_cur="$(_cg_num "${_cg_dir}/memory.current")"
  _proc_cap=""; _mem_cap=""
  if [ -n "$_pids_max" ]; then
    _proc_cap=$(( (_pids_max - ${_pids_cur:-0}) / STATIC_CHECK_PROCS_PER_SLOT ))
  fi
  if [ -n "$_mem_max" ]; then
    _mem_cap=$(( (_mem_max - ${_mem_cur:-0}) / STATIC_CHECK_BYTES_PER_SLOT ))
  fi
  if [ -n "$_proc_cap" ] || [ -n "$_mem_cap" ]; then
    _cap="${_mem_cap:-$_proc_cap}"
    if [ -n "$_proc_cap" ] && [ "$_proc_cap" -lt "$_cap" ]; then _cap="$_proc_cap"; fi
    [ "$_cap" -lt 1 ] && _cap=1
    printf '_run_par_max=%s\nbasis=cgroup-envelope\npids.max=%s\npids.current=%s\nmemory.max=%s\nmemory.current=%s\nprocs_per_slot=%s\nbytes_per_slot=%s\nproc_cap=%s\nmem_cap=%s\n' \
      "$_cap" "${_pids_max:-max}" "${_pids_cur:-0}" "${_mem_max:-max}" "${_mem_cur:-0}" \
      "$STATIC_CHECK_PROCS_PER_SLOT" "$STATIC_CHECK_BYTES_PER_SLOT" "${_proc_cap:-n/a}" "${_mem_cap:-n/a}"
    return 0
  fi
  local _mem_total_kb _total_cap
  _mem_total_kb="$(awk '/^MemTotal:/{print $2; exit}' /proc/meminfo 2>/dev/null)"
  case "$_mem_total_kb" in ''|*[!0-9]*) _mem_total_kb="" ;; esac
  if [ -n "$_mem_total_kb" ]; then
    _total_cap=$(( (_mem_total_kb * 1024) / STATIC_CHECK_BYTES_PER_SLOT ))
    [ "$_total_cap" -lt 1 ] && _total_cap=1
    printf '_run_par_max=%s\nbasis=host-memory:MemTotal\nMemTotal_kB=%s\nbytes_per_slot=%s\n' \
      "$_total_cap" "$_mem_total_kb" "$STATIC_CHECK_BYTES_PER_SLOT"
    return 0
  fi
  printf '_run_par_max=\nbasis=not-evaluated\nreason=no STATIC_CHECK_CONCURRENCY, no finite cgroup pids.max/memory.max, and /proc/meminfo MemTotal is unreadable\n'
  return 3
}

# ── timestamp helpers (nanosecond where available, seconds fallback) ───────────────────────────────
_checker_cost_now_ns() {
  date +%s%N 2>/dev/null || date +%s
}
_checker_cost_ms_between() {
  local _s="$1" _e="$2"
  # ns timestamps are 16 digits; sec timestamps are 10.
  if [ "${#_s}" -ge 13 ] && [ "${#_e}" -ge 13 ]; then
    echo "$(( (_e - _s) / 1000000 ))"
  else
    echo "$(( (_e - _s) * 1000 ))"
  fi
}

# ── append one cost row (no timing — the caller already measured ms) ────────────────────────────────
# verdict ∈ {pass, fail, not-evaluated} is derived by the CALLER from the command's exit code via the
# same three-state convention as RUN_CHECKER_EXIT_NOT_EVALUATED (0→pass, 3→not-evaluated, other
# non-zero→fail) — the field is recorded, never judged here (gap-checker-cost-jsonl-add-verdict-field).
checker_cost_append() {
  local _name="$1" _ms="$2" _n="${3:-1}" _verdict="${4:-}"
  local _load _file _at
  if [ -n "${CHECKER_COST_LOAD_OVERRIDE:-}" ]; then
    _load="${CHECKER_COST_LOAD_OVERRIDE}"
  else
    _load="$(awk '{print $1}' /proc/loadavg 2>/dev/null || echo 0)"
  fi
  _file="${CHECKER_COST_FILE:-${repo_root:-.}/.quay/checker-cost.jsonl}"
  _at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  mkdir -p "$(dirname "$_file")"
  # names are [a-z0-9-]+ identifiers — safe to embed directly (documented constraint).
  printf '{"name":"%s","ms":%s,"n":%s,"load":%s,"at":"%s","verdict":"%s"}\n' \
    "$_name" "$_ms" "$_n" "$_load" "$_at" "$_verdict" >> "$_file"
}

# ── run a criterion, time it, record its cost, return its exit code ────────────────────────────────
# set -e safe: the `if "$@"` form exempts the command from errexit, so a failing checker is
# recorded and the FAILURE is propagated via the return code (caller's set -e aborts, unchanged).
# The timed+recorded core is _run_checker_one; run_checker dispatches on RUN_CHECKER_PARALLEL.
_run_checker_one() {
  local _name="$1"; shift
  local _start _end _ms _rc=0 _verdict
  _start="$(_checker_cost_now_ns)"
  if "$@"; then
    _rc=0
  else
    _rc=$?
  fi
  _end="$(_checker_cost_now_ns)"
  _ms="$(_checker_cost_ms_between "$_start" "$_end")"
  # Map the ALREADY-computed _rc to a three-state verdict (gap-checker-cost-jsonl-add-verdict-field):
  # 0→pass, RUN_CHECKER_EXIT_NOT_EVALUATED(3)→not-evaluated, other non-zero→fail. The parallel path
  # reaches here through the SAME _run_checker_one (run_checker backgrounds `_run_checker_one`), so
  # this is the single mapping site — the verdict is passed down, never recomputed.
  if [ "$_rc" -eq 0 ]; then
    _verdict="pass"
  elif [ "$_rc" -eq "$RUN_CHECKER_EXIT_NOT_EVALUATED" ]; then
    _verdict="not-evaluated"
  else
    _verdict="fail"
  fi
  checker_cost_append "$_name" "$_ms" "${CHECKER_COST_N:-1}" "$_verdict"
  return "$_rc"
}

# ── parallel-mode support (gap-run-static-checks-zero-concurrency-can-parallelize) ──────────────────
# run_static_checks launches ~20 independent read-only checkers; sequential execution was structural
# zero-concurrency (no &/wait/xargs -P). When RUN_CHECKER_PARALLEL=1, run_checker backgrounds the
# timed+recorded run (concurrency = static_check_concurrency_basis — STATIC_CHECK_CONCURRENCY when
# declared, else the cgroup-envelope / MemTotal derivation above; ⛔ never bare `nproc`)
# and returns immediately; the caller MUST call run_checker_parallel_wait
# before continuing. The wait collects every checker's exit code from a per-run results file and
# FAILS CLOSED if any failed (AC3 — a failing checker is never masked by its siblings' output, and
# its name is reported), while every checker's cost row is still appended (AC4 — the backgrounded
# run completes checker_cost_append before the wait observes it). The scoped tier leaves
# RUN_CHECKER_PARALLEL unset, so its single evals run synchronously — unchanged.

_run_par_results_file=""
_run_par_launched=0
_run_par_max=0
_run_par_failures=()
_run_par_not_evaluated=()
# DECLARED ciScope=not-applicable items that landed NOT-EVALUATED this run — the run's not-evaluated
# LIST (see the CI-scope block at the top). Kept separate from `_run_par_not_evaluated` (undeclared,
# which keep their per-item `STATIC_CHECK_NOT_EVALUATED:` line) so the two are never conflated.
_run_par_declared_not_evaluated=()
_run_par_first_rc=0

_run_par_done_count() {
  if [ -n "$_run_par_results_file" ] && [ -f "$_run_par_results_file" ]; then
    wc -l < "$_run_par_results_file" | tr -d ' '
  else
    echo 0
  fi
}

# Block while the pool is at capacity (running ≥ _run_par_max). `wait -n` releases a slot the
# moment ANY backgrounded checker exits; attribution is done later from the results file, so the
# identity of the just-finished job is irrelevant here.
_run_par_wait_slot() {
  while [ "$((_run_par_launched - $(_run_par_done_count)))" -ge "$_run_par_max" ]; do
    wait -n 2>/dev/null || true
  done
}

run_checker() {
  local _name="$1"; shift
  if [ "${RUN_CHECKER_PARALLEL:-0}" = "1" ]; then
    if [ "$_run_par_max" -lt 1 ]; then
      _run_par_max="${STATIC_CHECK_CONCURRENCY:-}"
      if [ -z "$_run_par_max" ]; then
        _run_par_max="$(static_check_concurrency_basis | awk -F= '$1=="_run_par_max"{print $2; exit}')"
      fi
      case "$_run_par_max" in ''|*[!0-9]*) _run_par_max=0 ;; esac
      if [ "$_run_par_max" -lt 1 ]; then
        # NOT-EVALUATED is its own state (硬规则 3b): ⛔ never silently fall back to `nproc` (the
        # defect this derivation replaces). Run the pool SEQUENTIALLY — the safe direction — and say
        # so on stderr; the suite still completes, it just pays the serial cost.
        echo "STATIC_CONCURRENCY_NOT_EVALUATED: no env cap / finite cgroup envelope / MemTotal could be read — running static checkers sequentially" >&2
        _run_par_max=1
      fi
      # ONE value for BOTH static-check layers (硬规则 5b): export it, so a slot's child
      # checker-mutation-check.ts inherits the SAME cap instead of deriving a second one.
      export STATIC_CHECK_CONCURRENCY="$_run_par_max"
    fi
    if [ -z "$_run_par_results_file" ]; then
      _run_par_results_file="$(mktemp "${TMPDIR:-/tmp}/checker-cost-results-XXXXXX")"
    fi
    _run_par_wait_slot
    _run_par_launched=$((_run_par_launched + 1))
    (
      _rc=0
      _run_checker_one "$_name" "$@" || _rc=$?
      # `|` never appears in a checker name ([A-Za-z0-9_.-]+ documented constraint) — safe split.
      printf '%s|%s\n' "$_name" "$_rc" >> "$_run_par_results_file"
    ) &
    return 0
  fi
  # Synchronous (scoped tier / doc checks). NOT-EVALUATED (exit 3) must not abort the suite under
  # `set -e`: surface it on stderr (counted separately, never conflated with a pass) and return 0 —
  # a RED (1) or usage error (2) still propagates as before. The `if` form keeps the `$?` capture off
  # a pipe-bearing line (instrument-failure-check FAMILY-3 flags a `$?` read after a pipe character).
  local _rc=0
  if _run_checker_one "$_name" "$@"; then
    _rc=0
  else
    _rc=$?
  fi
  if [ "$_rc" -eq "$RUN_CHECKER_EXIT_NOT_EVALUATED" ]; then
    # DECLARED vs UNDECLARED (see the CI-scope block at the top of this file): a declared
    # (structurally CI-un-evaluable) checker goes into this run's not-evaluated LIST instead of the
    # per-item line; an undeclared one keeps the original line verbatim (⛔ the declaration surface is
    # not a silencer — AC3's negative control).
    local _ci_scope
    _ci_scope="$(_checker_ci_scope_of "$_name")"
    if [ -n "$_ci_scope" ]; then
      echo "STATIC_GATE_NOT_EVALUATED_THIS_RUN: ${_name} ciScope=${_ci_scope%%|*}" >&2
    else
      echo "STATIC_CHECK_NOT_EVALUATED: ${_name}" >&2
    fi
    return 0
  fi
  # FAIL-CLOSED MACHINE LINE (gap-scoped-static-check-red-no-fail-machine-line): the parallel wait
  # (run_checker_parallel_wait) already emits `STATIC_CHECK_FAILED: <name> exit=<rc>` per failing
  # checker, but the synchronous scoped tier left a RED (1) / usage error (2) with NO machine line —
  # a fail-closed checker's identity vanished from the carrier (hard rule 3b/4b/9), so worker-driver's
  # extractFailureSummary fell back to a benign preamble ("copied N file(s)" + a module warning). Emit
  # the SAME machine line here so a scoped-gate red carries the checker name + exit code. NOT-EVALUATED
  # (3) already emitted its distinct STATIC_CHECK_NOT_EVALUATED line above; exit 0 emits nothing.
  if [ "$_rc" -ne 0 ]; then
    echo "STATIC_CHECK_FAILED: ${_name} exit=${_rc}" >&2
  fi
  return "$_rc"
}

# Wait for all launched checkers, report any failures, fail closed (AC3). Every exit is recorded
# (AC4 — each backgrounded _run_checker_one appended before the wait observed it). Returns the FIRST
# failing checker's exit code (0 if all clean) and resets the pool state for a later call.
#
# FAIL-CLOSED MACHINE LINE (gap-static-check-red-failures-capture-only-task-contract-shape): the
# human-readable summary (`static checks FAILED (fail-closed): <names>(exit=<rc>)`) is what a human
# reads, but full-suite-runner's failures[] capture cannot regex the summary shape (it only knew the
# task-contract VIOLATION/summary/ratchet forms — a fail-closed checker's 真因 got ZERO entries into
# the round record). Emit ONE machine-parseable line per failing checker on stderr:
#   STATIC_CHECK_FAILED: <name> exit=<rc>
# The runner's isStaticCheckFailureLine + extractFailClosedChecker parse this into failures[] (the
# 真因: fail-closed checker name + exit code), separated from the VIOLATION detail lines (AC2).
run_checker_parallel_wait() {
  while [ "$((_run_par_launched - $(_run_par_done_count)))" -gt 0 ]; do
    wait -n 2>/dev/null || true
  done
  local _name _rc _fail=0 _ret=0 _ci_scope_for=""
  if [ -n "$_run_par_results_file" ] && [ -f "$_run_par_results_file" ]; then
    while IFS='|' read -r _name _rc; do
      if [ -z "$_rc" ] || [ "$_rc" -eq 0 ]; then
        continue
      fi
      if [ "$_rc" -eq "$RUN_CHECKER_EXIT_NOT_EVALUATED" ]; then
        # NOT-EVALUATED (exit 3) — a THIRD state, neither RED nor PASS (gap-not-evaluated-harness-
        # third-state). Counted separately: surfaced as a distinct stderr line (never
        # STATIC_CHECK_FAILED, never a plain pass), never fail-closed.
        # DECLARED vs UNDECLARED (see the CI-scope block at the top of this file): a declared
        # (structurally CI-un-evaluable) checker is collected into this run's LIST below instead of
        # printing the per-item line; an undeclared one keeps the original line verbatim (⛔ the
        # declaration surface is not a silencer — AC3's negative control).
        _ci_scope_for=""
        _ci_scope_for="$(_checker_ci_scope_of "${_name}")"
        if [ -n "${_ci_scope_for}" ]; then
          _run_par_declared_not_evaluated+=("${_name}|${_ci_scope_for%%|*}")
          continue
        fi
        echo "STATIC_CHECK_NOT_EVALUATED: ${_name}" >&2
        _run_par_not_evaluated+=("${_name}")
        continue
      fi
      _fail=1
      [ "$_run_par_first_rc" -eq 0 ] && _run_par_first_rc="$_rc"
      _run_par_failures+=("${_name}|${_rc}")
    done < "$_run_par_results_file"
    rm -f "$_run_par_results_file"
    _run_par_results_file=""
  fi
  _ret="$_run_par_first_rc"
  if [ "$_fail" -ne 0 ]; then
    local _msg="checker-cost-lib: run_checker_parallel_wait — static checks FAILED (fail-closed): "
    local _entry _parsed_name _parsed_rc _first=1
    for _entry in "${_run_par_failures[@]}"; do
      _parsed_name="${_entry%%|*}"
      _parsed_rc="${_entry##*|}"
      echo "STATIC_CHECK_FAILED: ${_parsed_name} exit=${_parsed_rc}" >&2
      if [ "$_first" -eq 1 ]; then
        _msg="${_msg}${_parsed_name}(exit=${_parsed_rc})"
        _first=0
      else
        _msg="${_msg} ${_parsed_name}(exit=${_parsed_rc})"
      fi
    done
    _run_par_failures=()
    _run_par_not_evaluated=()
    _run_par_declared_not_evaluated=()
    _run_par_first_rc=0
    _run_par_launched=0
    RUN_CHECKER_PARALLEL=0
    echo "$_msg" >&2
    return "$_ret"
  fi
  if [ "${#_run_par_not_evaluated[@]}" -gt 0 ]; then
    echo "checker-cost-lib: ${#_run_par_not_evaluated[@]} checker(s) NOT-EVALUATED (third state, not a failure): ${_run_par_not_evaluated[*]}" >&2
  fi
  # THIS RUN'S NOT-EVALUATED LIST for DECLARED items (ciScope=not-applicable, read from
  # plugin/scripts/static-gate-ci-scope.txt). These deliberately do NOT carry the per-item
  # `STATIC_CHECK_NOT_EVALUATED:` line (that line is what every reader learned to skip), but they are
  # NOT deleted either: they appear here, once per run, with their declared scope — auditable in the
  # suite log (⛔ not a silencer; hard rule 9).
  if [ "${#_run_par_declared_not_evaluated[@]}" -gt 0 ]; then
    local _declared_list="" _declared_entry
    for _declared_entry in "${_run_par_declared_not_evaluated[@]}"; do
      _declared_list="${_declared_list:+${_declared_list}, }${_declared_entry%%|*} (ciScope=${_declared_entry##*|})"
    done
    echo "STATIC_GATE_NOT_EVALUATED_THIS_RUN: ${#_run_par_declared_not_evaluated[@]} declared item(s): ${_declared_list}" >&2
  fi
  _run_par_failures=()
  _run_par_not_evaluated=()
  _run_par_declared_not_evaluated=()
  _run_par_first_rc=0
  _run_par_launched=0
  RUN_CHECKER_PARALLEL=0
  return 0
}

# ── direct entry: the READ-ONLY concurrency reading (`--print-concurrency`) ─────────────────────────
# ⛔ Skipped when SOURCED (every suite consumer sources this file). This is the one-command answer to
# "how many static checkers run at once, and on WHICH quantity" (AC1):
#   bash plugin/scripts/checker-cost-lib.sh --print-concurrency          # all rows
#   bash plugin/scripts/checker-cost-lib.sh --print-concurrency --value  # the bare integer
# Exit 0 = evaluable; exit 3 = NOT-EVALUATED (the rows name the missing readings; it never prints a
# `nproc` number wearing the shape of a derived cap — 硬规则 3b).
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  case "${1:-}" in
    --print-concurrency)
      _out="$(static_check_concurrency_basis)"; _rc=$?
      if [ "${2:-}" = "--value" ]; then
        printf '%s\n' "$_out" | awk -F= '$1=="_run_par_max"{print $2; exit}'
      else
        printf '%s\n' "$_out"
      fi
      exit "$_rc"
      ;;
    --help|-h)
      echo "checker-cost-lib.sh — criterion-cost recording wrapper (normally SOURCED by scripts/test.sh)"
      echo "usage: bash checker-cost-lib.sh --print-concurrency [--value]"
      echo "  prints _run_par_max=<n>, basis=<...>, and the basis's own readings (declared env cap /"
      echo "  cgroup pids.max+memory.max / MemTotal). Never derived from nproc."
      echo "  exit 0 = evaluable; exit 3 = NOT-EVALUATED (no env cap, no finite cgroup envelope, no MemTotal)"
      exit 0
      ;;
    *)
      echo "checker-cost-lib.sh: usage: bash checker-cost-lib.sh --print-concurrency [--value]" >&2
      echo "  (this file is normally sourced by scripts/test.sh; direct entry exists only for the read-only reading)" >&2
      exit 2
      ;;
  esac
fi
