#!/usr/bin/env bash
# plugin/scripts/resource-gate.sh — the shared resource gate for heavy operations
# (gap-loop-mechanism-lives-outside-the-package-and-cannot-ship: moved here from scripts/; all
#  callers now use this canonical path — no old-path shim left behind)
# (gap-no-resource-awareness-heavy-ops-run-blind).
#
# Both layers (inner loop's test.sh, outer loop's orchestrator-loop-tick) call this BEFORE a heavy
# operation (a full test suite) instead of each layer eyeballing `load` and guessing. It reads
# structural signals — `/proc/pressure/cpu`, `free -m` available, node pids via cmdline —
# prints numbers AND verdicts, and exits 0=GO / non-0=WAIT.
#
# ── SCOPE — a SOFT, per-invocation host read; NOT a cross-project reservation ────────────────────────
# (gap-cross-project-resource-gate-no-declarative-quota-or-shared-slot; DIR-132 2026-10-09)
# WHAT IT IS: a ONE-SHOT, READ-ONLY snapshot of host-level signals (PSI / loadavg / mem). It exits
# immediately and HOLDS NOTHING. Two callers in two different repos can each invoke it in the same
# instant, each read "host idle ⇒ GO", and each launch a heavy op (a full suite) — the check covers
# only the instant before the start line, not the "the other side is about to start too" window.
# WHAT IT IS NOT: a cross-repo mutex / shared slot / declarative quota. There is NO cross-repository
# shared lock today — the suite single-flight slots (`suite-lock-slots.ts` `suiteLockBase()`) resolve
# to EACH repo's OWN `git-common-dir → <root>/.git`, so this repo's "at most S suites at once"
# (concurrentSuiteSlots) does NOT extend to "this repo + project B at most S". The gate's guarantee
# is therefore SOFT (weak coordination on shared host metrics), never a hard mutual-exclusion
# guarantee — do not read its GO as "I have reserved a slot".
# MEASURED BASELINE (2026-10-09, this repo + an empty third-party root): two `--for full-suite
# --json` calls launched back-to-back from the two roots BOTH returned GO (exit 0) — no mutual
# exclusion observed, because none exists. A cross-process file lock (e.g. a fixed
# `~/.quay-global/resource-gate.lock`, held ONLY over "check + reserve", NOT over the whole run —
# else it degenerates into a new global single-flight lock that serializes both projects' heavy ops)
# was DESIGNED and DEFERRED by DIR-132 pending real incidence data (CLAUDE.md hard rule 12: no
# invented mechanism without a measured occurrence rate). That lock is the mechanism to build IF a
# real two-project simultaneous-GO collision is ever observed; until then this stays an OBSERVATION
# ITEM, recorded in the gap task above — ⛔ not implemented here.
#
# Admission policy (2026-12-11 capacity review): host PSI `some avg10` is recorded as a latency /
# contention observation, not a machine-capacity veto. It measures whether SOME task stalled, not the
# fraction of all CPU capacity consumed; observed 77% idle on a 128-CPU host while PSI avg10 was high.
# The hard CPU stop remains the load-overload window (load >= nproc × LOAD_OVER_FACTOR ⇒ WAIT), whose
# red-round correlation is recorded in gap-resource-gate-psi-does-not-capture-load-flake-driver. Memory
# availability stays a hard OOM guard. Caller-cgroup PSI is telemetry only: the suite's systemd scope
# is created after this admission check, so the caller cgroup cannot predict future suite pressure.
#
# Usage:
#   plugin/scripts/resource-gate.sh                    # report mode: print numbers + verdict, exit 0
#   plugin/scripts/resource-gate.sh --for full-suite     # gate mode:   WAIT → exit non-0 (fail-closed)
#   plugin/scripts/resource-gate.sh --for full-suite --suite-admission
#                                                      # gate mode + SUITE-SLOT admission (gap-fanin-
#                                                      # suite-two-slot-canary AC4): ALSO WAIT when the
#                                                      # configured S slots are held by other suites.
#                                                      # Opt-in so the default answer stays a host-
#                                                      # capacity read (two suites running is normal).
#
# Contract (from the task's ## Contract block):
#   measure   cpu_stall   = /proc/pressure/cpu 的 some avg10 字段
#   measure   mem_avail   = free -m 的 available 列 (MB)
#   measure   heavy_procs = node 进程数（cmdline 枚举，host 无关——不写字面量 comm）
#   measure   loadavg     = /proc/loadavg 的 1-min 字段（过载窗口补充判据, gap-resource-gate-psi-does-not-capture-load-flake-driver）
#   measure   runq        = /proc/stat 的 procs_running(R) / procs_blocked(D) 及其和 R+D —— **瞬时**计数，
#                           与滞后的 loadavg(1-min EWMA) 并列【记录】。⛔ 不进任何判定（无 WAIT 标记）；
#                           判据是否改用它们，由落地后的分量回归决定
#                           (gap-resource-gate-reads-lagging-loadavg-not-instantaneous-rd)
#   measure   cpu_stall   = host /proc/pressure/cpu `some avg10`（telemetry; cpu_wait marks band only）
#   measure   own_psi / own_throttle = caller cgroup direct readings (telemetry only; not future suite scope)
#   band      mem_ok      = free -m available >= MEM_LIMIT_MB
#   band      load_ok     = load < nproc × LOAD_OVER_FACTOR（默认 2）
#   invariant host_psi_is_not_capacity_veto = high numeric PSI + memory/load headroom ⇒ GO
#   invariant missing_required_signal_fails_closed = unreadable host PSI/load/memory ⇒ WAIT
#   measure   swap_total_kb / swap_used_kb = /proc/meminfo SwapTotal / (SwapTotal−SwapFree)
#                           —— **telemetry only**（记录/诊断/归因）。⛔ 不进 VERDICT/CLASSIFICATION：
#                           内存 WAIT 只由 MemAvailable 触发，过载 WAIT 只由 load 触发
#   invariant host_swap_is_not_capacity_veto = same CPU/mem/load readings + swap 0 ↔ swap 满载
#                           ⇒ identical verdict/classification/exit，telemetry swap 字段允许不同
#                           (gap-resource-gate-swap-telemetry-not-veto；历史操作条件「等 swap 降到
#                            8 GiB」明确不是本门的判据)
#   invoke    `plugin/scripts/resource-gate.sh --for full-suite --json`
#   control   host some avg10 high + load/memory in band ⇒ GO, classification=host-psi-high-capacity-available
#   control   inject load >= nproc×2 or memory < MEM_LIMIT_MB ⇒ WAIT
#   control   inject swap 0 ↔ 33554432kB with identical seams ⇒ same verdict (swap is not a selector)
#
# AC4 — the node-process count enumerates via CMDLINE (host-independent — the `node-MainThread` comm
# literal is host/Node-version-dependent: boheidc Node v24.19.0 comm=`MainThread` ⇒ 恒 0). NOT
# `pgrep -f` (matches any cmdline containing "node", including the caller) and NOT `grep -x node`
# (a fragment — always returns 0; this repo has stepped on both twice). The comm literal survives
# only as the dual-read self-check cross-count (count_comm_node_mainthread).
#
# AC10 — orphaned node processes (ppid=1 AND cwd ends with " (deleted)") are printed as a separate
# line. They do NOT participate in the GO/WAIT verdict — but if they are never listed, they are
# never discovered (measured 2026-08-03: two, alive 17.4h, ~200MB — the same shape as stranded
# worktrees: finished work nobody reclaimed, with no alarm channel).
#
# Test seams (env overrides; for the unit test in plugin/test/resource-gate.test.mjs):
#   RESOURCE_GATE_TEST_CPU_AVG10    — override the cpu some avg10 reading (float)
#   RESOURCE_GATE_TEST_MEM_AVAIL_MB — override the mem_avail reading (MB, integer)
#   RESOURCE_GATE_TEST_NODE_PROCS   — override the pgrep count (integer)
#   RESOURCE_GATE_TEST_ORPHANS      — override the orphan list ("pid:cwd" semicolon-separated)
#   RESOURCE_GATE_TEST_NPROC        — override nproc (integer; also used for the invariant check)
#   RESOURCE_GATE_TEST_PROCS_RUNNING / RESOURCE_GATE_TEST_PROCS_BLOCKED — override the /proc/stat
#                                     run-queue components (integers; telemetry-only readings — they
#                                     change no verdict, so these seams only pin the printed/JSON values)
#   RESOURCE_GATE_TEST_SWAP_KB / RESOURCE_GATE_TEST_SWAP_USED_KB — override the host swap capacity /
#                                     usage readings (kB, integer). TELEMETRY-ONLY seams: no verdict
#                                     reads them, so they exist to pin the printed/JSON values and to
#                                     prove the 0-vs-full pair yields the SAME verdict
#                                     (resource-gate-s02.test.mjs)
#   RESOURCE_GATE_TEST_CGROUP_DIR   — override the own-cgroup directory whose cpu.pressure / cpu.max /
#                                     cpu.stat are read (the AC1/AC2 controlled-run seam; the real
#                                     derivation is /sys/fs/cgroup + /proc/self/cgroup `0::<path>`)
#   RESOURCE_GATE_OWN_PSI_LIMIT     — own-idle band (default 1); RESOURCE_GATE_OWN_IDLE=0 is the
#                                     kill-switch that restores the host-only verdict (printed, never silent)
#
# CROSS-LAYER TOTAL BUDGET (gap-test-concurrency-cap-does-not-scope-nested-spawns AC1, the A face):
# the gate REPORTS the same shared total-process-budget authority
# (plugin/scripts/process-budget.sh — total_budget = nproc, in_use = node procs across
# ALL worktrees) that scripts/test.sh's default_concurrency_formula and cap-from-gate.ts consume.
# A worktree's full-suite caller and the outer runner therefore see the shared budget numbers, not a
# per-layer read. Fail-open: an unreadable authority prints `unreadable` rather than wedging the gate.

# ── 统一 --help（gap-scripts-sprawl：用法在前、退出 0、无业务副作用）────────────────────
if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [参数…]"; fi
  exit 0
fi
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
# The suite-slot canonical (single definition point for "how many suites may run at once" + the slot
# admission reading). Sourcing is side-effect-free (functions only) — gap-fanin-suite-two-slot-canary.
. "${SCRIPT_DIR}/suite-slot-lib.sh"
GATE_TIMESTAMP="$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)"
GATE_PID=$$

MODE="report"        # report | full-suite
# CPU_LIMIT — the binary full-suite gate's WAIT threshold on cpu `some avg10`. UNIFIED with
# cap-from-gate.ts's WAIT_THRESHOLD (60, the mechanism constant; see
# gap-resource-gate-two-thresholds-test-sh-vs-cap-from-gate): the full-suite gate refuses a suite
# EXACTLY when the dispatch cap would leave the GO band — a load in the 40-60 region used to make
# the suite WAIT (old limit 40) while dispatch kept GO (cap go<60), the "suite refuses + dispatch
# continues" imbalance that can form a red-window loop. The drift invariant is pinned mechanically
# in plugin/test/resource-gate.test.mjs (CPU_LIMIT default == cap-from-gate WAIT_THRESHOLD).
CPU_LIMIT="${RESOURCE_GATE_CPU_LIMIT:-60}"
MEM_LIMIT_MB="${RESOURCE_GATE_MEM_LIMIT_MB:-2048}"
# ── AC3 (gap-resource-gate-psi-does-not-capture-load-flake-driver) ────────────────────────────────────
# LOAD_OVER_FACTOR — the OVERLOAD-WINDOW supplementary criterion. PSI `some avg10` measures CPU
# contention directly but MISSED the load-flake driver: a machine at load 11.76 / nproc=4 (~3×
# oversubscription) with PSI only 8.27 (< 60) returned GO and the round started into an overload
# window (loop-shipping flake at load 6.4/6.04/11.76, round-230/231/232). Load average (the
# /proc/loadavg 1-min field — runnable + uninterruptible queue depth, including the loop's own
# claude sessions) is the hard overload-window criterion: load >= nproc × LOAD_OVER_FACTOR ⇒ WAIT.
# Host PSI remains a latency observation and does not veto while memory/load capacity is available.
LOAD_OVER_FACTOR="${RESOURCE_GATE_LOAD_OVER_FACTOR:-2}"
# Concurrent-suite slot count S (QUAY_MAX_CONCURRENT_SUITES — 旋钮②, current 2): the number of full
# suites the single-flight lock allows to run at once. The gate itself does NOT RE-READ S for verdict
# purposes; suite concurrency and slots are enforced by the shared budget and lock. The gate does NOT
# reject a numerically high PSI by itself; it still refuses the memory cliff and load overload window.
# The per-suite lane budget is a PURE
# computation in the lane derivations — gap-suite-budget-oversubscribe); the knob is read live by
# full-suite-runner.ts's concurrentSuiteSlots()/defaultLaneCount() and test.sh's
# serial_lowconc_host_default / default_concurrency_formula.
# ── AC2 (gap-worktree-scoped-runs-consume-resources-but-produce-no-signal) ───────────────────────────
# main-repo vs worktree priority: the main repo may pass --main-repo-priority to bypass load_wait only
# when worktree node --test processes are the measured, deferrable load source. A worktree caller never
# receives this override. Neither priority nor PSI can override the memory hard stop.
PRIORITY=0                     # 1 = caller passed --main-repo-priority (AC2)
WORKTREE_LOAD_MIN="${RESOURCE_GATE_WORKTREE_LOAD_MIN:-4}"              # min worktree node --test procs to consider worktree load "dominant"
WORKTREE_PRIORITY_CEILING="${RESOURCE_GATE_WORKTREE_PRIORITY_CEILING:-85}" # telemetry band only; never an admission veto

# ── argument parsing ───────────────────────────────────────────────────────────────────────────────
# AC99 — machine-readable interface: `--json` emits ONE JSON document on stdout (the System view
# consumes it). Exit code semantics are unchanged; report-mode TEXT output is byte-identical when
# `--json` is absent (cap-from-gate.ts / resource-gate.test.mjs parse the text).
JSON=0
# gap-fanin-suite-two-slot-canary AC4 — `--suite-admission`: make the verdict ALSO answer "is there a
# suite slot for this caller?" (WAIT when the configured S slots are taken by OTHER suites). OPT-IN
# because the default gate answer is a host-capacity read: a caller that only wants "is the machine
# busy" must not become ambient-slot-dependent (two suites running is the NORMAL 2-slot regime, and a
# test asserting host-capacity GO would otherwise flake on it). The suite's own slot is EXCLUDED (see
# suite_slot_admission) so a suite that already acquired its slot never refuses itself.
SUITE_ADMISSION=0
# AC2 (gap-worktree-scoped-runs-consume-resources-but-produce-no-signal): the main repo's
# full-suite caller MAY pass --main-repo-priority. Unknown args fail-closed (usage). AC99 adds
# `--json` in ANY position (bare, before/after `--for full-suite`).
while [ $# -gt 0 ]; do
  case "$1" in
    --json) JSON=1; shift ;;
    --suite-admission) SUITE_ADMISSION=1; shift ;;
    --for)
      shift
      if [ "${1:-}" = "full-suite" ]; then MODE="full-suite"; shift
      else
        echo "usage: plugin/scripts/resource-gate.sh [--json] [--for full-suite [--main-repo-priority]]" >&2
        exit 2
      fi
      ;;
    --main-repo-priority) PRIORITY=1; shift ;;
    -h|--help)
      # same canonical help as the $1 branch above (tool_help prints the header block; the old fixed
      # `sed -n '2,14p'` range truncated the header once the SCOPE block was added above it). Kept on
      # ONE line: this file is under the zero-slack sh-census ratchet (sh-census-check.ts), so the
      # diff must be line-neutral in code lines.
      _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"; { [ -f "$_gap_help_lib" ] && . "$_gap_help_lib" && tool_help "$0"; } || echo "用法: bash $(basename "$0") [参数…]"
      exit 0
      ;;
    *)
      echo "usage: plugin/scripts/resource-gate.sh [--json] [--for full-suite [--main-repo-priority]]" >&2
      exit 2
      ;;
  esac
done

# ── readings (structural signals) ──────────────────────────────────────────────────────────────────

# cpu some avg10 from /proc/pressure/cpu (line 1: some avg10=.. avg60=.. avg300=.. total=..)
read_cpu_avg10() {
  awk 'NR==1{for(i=1;i<=NF;i++){if($i ~ /^avg10=/){sub(/^avg10=/,"",$i); print $i; exit}}}' \
    /proc/pressure/cpu
}

# cpu some avg300 from /proc/pressure/cpu (5-minute window — the ADAPTIVE-CONCURRENCY signal;
# gap-adaptive-concurrency-cap-tied-to-resource-gate AC2: avg300 matches the dispatch rhythm
# (25-min tick / 15-90-min subagents), avg10 (10s) is 1-2 orders of magnitude faster than the
# actuator and would react to jitter that dispatch cannot track). Same parse as avg10, different field.
read_cpu_avg300() {
  awk 'NR==1{for(i=1;i<=NF;i++){if($i ~ /^avg300=/){sub(/^avg300=/,"",$i); print $i; exit}}}' \
    /proc/pressure/cpu
}

# mem available in MB (the `available` column of `free -m`, NOT the `free` column — AC contract).
read_mem_avail_mb() {
  free -m | awk 'NR==2{print $7}'
}

# swap CAPACITY in kB (SwapTotal; 0 ⇒ no degradation ramp; OOM is a cliff).
# ⛔ TELEMETRY ONLY — SwapTotal answers "这台机器有多少 swap", NOT "用了多少" (the retired operational
# WAIT condition 「等 swap 降到 8 GiB」 was a USAGE question, answered by read_swap_used_kb below).
# Neither reading selects a verdict: the memory stop is MemAvailable, the overload stop is load
# (gap-resource-gate-swap-telemetry-not-veto; pinned behaviourally by the swap 0 ↔ full pair in
# plugin/test/resource-gate-s02.test.mjs and positionally by resource-gate-s03.test.mjs' source audit).
# ⚠️ Folded onto ONE code line: sh-census-check.ts's zero-slack embeddedInterpreterLines ratchet charges
# this whole file, so each added code line must be paid for by folding another (net −1 here — the block
# is one code line SHORTER than develop; plugin/sh-census-baseline.json carries the matching re-anchor,
# because AC6 demands the committed baseline EQUAL the live reading, not merely be ≥ it).
read_swap_kb() { awk '/^SwapTotal:/{print $2}' /proc/meminfo; }
# swap USED in kB = SwapTotal − SwapFree. `unreadable` (⛔ never 0) when either field is absent: a
# synthesized 0 would read as "no swap in use" exactly when the instrument failed (硬规则 3b: 缺值=未查).
swap_used_kb_reading() { awk '/^SwapTotal:/{t=$2} /^SwapFree:/{f=$2} END{print (t==""||f==""?"unreadable":t-f)}' /proc/meminfo; }

# 1-minute load average from /proc/loadavg (field 1) — the OVERLOAD-WINDOW supplementary signal
# (gap-resource-gate-psi-does-not-capture-load-flake-driver AC3). Unlike PSI (CPU contention only),
# load average counts runnable + uninterruptible tasks — it includes I/O wait and the loop's own
# claude sessions, the quantities that tracked the red rounds (load 6.4/6.04/11.76 while PSI 8-10).
read_loadavg() {
  awk '{print $1}' /proc/loadavg
}

# ── own-cgroup readers (gap-resource-gate-host-psi-starves-idle-workspace) ─────────────────────────
# The host `/proc/pressure/cpu` is an AGGREGATE over every cgroup on the machine. On a shared host a
# neighbouring tenant can pin it above CPU_LIMIT while THIS workspace's cgroup never stalls
# (measured 2026-12-11 14:15-14:26: host some avg10 79-84 vs own cpu.pressure 0.00, cpu.max=max,
# nr_throttled=0, CPU 83-91% idle, runq 12-15 of 128) — the old gate read only the aggregate and
# refused a completely idle workspace for >10 min (硬规则 4b: proxy vs direct quantity; 硬规则 3b:
# one reading could not tell "the machine is busy with someone else" from "I will run slowly").
# cgroup v2 line in /proc/self/cgroup is `0::<path>`; the unified mount root is /sys/fs/cgroup.
# ⛔ No host literal and no fabricated 0: cgroup v1 / missing cpu.pressure / unreadable runq all
# come back as `unreadable` and can NEVER claim idle — the verdict then degrades to the pre-existing
# host-only behaviour (fail-closed).
own_cgroup_path() {
  awk -F: '$1=="0" && $2=="" {print $3; exit}' /proc/self/cgroup 2>/dev/null
}
read_own_cpu_psi() {
  local v="$(awk 'NR==1{for(i=1;i<=NF;i++){if($i ~ /^avg10=/){sub(/^avg10=/,"",$i); print $i; exit}}}' "$1/cpu.pressure" 2>/dev/null)"
  echo "${v:-unreadable}"
}
read_own_cpu_max() {
  local v="$(awk 'NR==1{print $1 " " $2; exit}' "$1/cpu.max" 2>/dev/null)"
  echo "${v:-unreadable}"
}
# Own-cgroup CPU throttling is a DELTA over a 100 ms window, NOT cumulative nr_throttled.
read_own_throttle() {
  local d="$1" q="$2" a b delta state
  [ "$q" = "unreadable" ] && { echo "unreadable|unreadable|unreadable|unreadable"; return; }
  [ "${q%% *}" = "max" ] && { echo "not-limited|not-evaluated|not-evaluated|not-evaluated"; return; }
  a="$(awk '$1=="nr_throttled"{print $2; f=1} END{if(!f)print "unreadable"}' "$d/cpu.stat" 2>/dev/null)"
  case "$a" in ""|*[!0-9]*) echo "unreadable|unreadable|unreadable|unreadable"; return ;; esac
  sleep 0.1
  b="$(awk '$1=="nr_throttled"{print $2; f=1} END{if(!f)print "unreadable"}' "$d/cpu.stat" 2>/dev/null)"
  case "$b" in ""|*[!0-9]*) echo "unreadable|$a|unreadable|unreadable"; return ;; esac
  delta=$((b-a))
  if [ "$delta" -lt 0 ]; then state="unreadable"; delta="counter-reset"
  elif [ "$delta" -gt 0 ]; then state="throttling"
  else state="ok"; fi
  echo "$state|$a|$b|$delta"
}

# Instantaneous run-queue components from /proc/stat — `procs_running` (R: running + runnable) and
# `procs_blocked` (D: uninterruptible sleep), the kernel's own CURRENT counts. read_loadavg above
# answers a 1-MINUTE EXPONENTIAL MOVING AVERAGE: it remembers the last minute, it is not "now"
# (measured on this host 2026-10-16: load1 = 208.7 while instant R+D = 39 — a 5× gap).
# gap-resource-gate-reads-lagging-loadavg-not-instantaneous-rd records the two components BESIDE
# loadavg so the component regression that would justify changing the criterion can actually be
# computed (it could not before: procs_running/procs_blocked were read nowhere in this repo).
# ⛔ They feed NO verdict — the OVERLOAD-WINDOW criterion below stays loadavg-based.
# "unreadable" (never 0) when /proc/stat is missing a line: a synthesized 0 would read as "nothing
# was runnable" exactly when the instrument failed (硬规则 3b).
# ⛔ INLINE (not a named function) ON PURPOSE: this file is charged whole by sh-census-check.ts's
# zero-slack embeddedInterpreterLines ratchet, so the reading costs code lines — the one-line awk
# below and the four lines that consume it are paid for by the four folded `unmeasurable` guards
# further down (net ≠ +1). Extracting a helper here is not free.

# list_node_cmdline_pids — enumerate node pids by CMDLINE, NOT a comm literal.
# (gap-node-mainthread-comm-literal-host-dependent) The `node-MainThread` comm literal is
# HOST-DEPENDENT: boheidc (Node v24.19.0) reports comm=`MainThread`, so `pgrep -xc node-MainThread`
# silently returns 0 there (measured: comm `node-MainThread`=0 while cmdline node candidates=64, the
# real node count). A node process's cmdline argv[0] (the first `ps -o args=` field) is the node
# binary (`node` or a path ending in `/node`) — stable across hosts/Node versions. The comm literal
# survives ONLY as the dual-read self-check cross-count (count_comm_node_mainthread). Fail-open: a
# pid that exited between the ps snapshot and use is simply not in the snapshot.
list_node_cmdline() {
  ps -ww -e -o pid= -o args= 2>/dev/null | awk '
    {
      exe = $2
      if (exe == "node" || exe ~ /\/node$/) {
        cmdline = substr($0, index($0, exe))
        print $1 "\t" cmdline
      }
    }
  '
}

list_node_cmdline_pids() {
  list_node_cmdline | cut -f1
}

# count_comm_node_mainthread — the OLD comm-literal count (`node-MainThread`), kept ONLY as the
# dual-read self-check cross-count. On hosts where Node's comm differs (boheidc comm=`MainThread`)
# this returns 0 while cmdline sees node procs — the instrument-failure signal. "Reading the
# relationship", not a hardcoded "correct" literal (CLAUDE.md hard rule 4 推论二).
count_comm_node_mainthread() {
  ps -e -o pid= -o comm= 2>/dev/null | awk '$2 == "node-MainThread" { c++ } END { print c+0 }'
}

# real node process count — CMDLINE-based enumeration (host-independent, AC2). The old
# `pgrep -xc node-MainThread` comm literal is host/Node-version-dependent (boheidc comm=`MainThread`
# ⇒ 恒 0) — gap-node-mainthread-comm-literal-host-dependent. The comm literal survives only as the
# dual-read self-check cross-count.
read_node_procs() {
  list_node_cmdline_pids | wc -l
}

# orphaned node processes: ppid=1 AND cwd ends with " (deleted)". Informational only (AC10).
# Candidate pids from cmdline (host-independent — the old `pgrep -x node-MainThread` enumeration
# source was empty on hosts whose comm differs, so orphan detection NEVER reported). ONE ps pass gets
# pid+ppid; readlink /proc/<pid>/cwd runs ONLY for the ppid=1 candidates (not every node pid).
read_orphans() {
  local pid ppid cwd
  while IFS=' ' read -r pid ppid; do
    [ -n "${pid:-}" ] || continue
    [ "${ppid:-}" = "1" ] || continue
    cwd="$(readlink "/proc/$pid/cwd" 2>/dev/null || true)"
    case "$cwd" in
      *" (deleted)"*) printf 'pid=%s ppid=1 cwd=%s\n' "$pid" "$cwd" ;;
    esac
  done < <(ps -ww -e -o pid= -o ppid= -o args= 2>/dev/null | awk '$3 == "node" || $3 ~ /\/node$/ { print $1, $2 }')
}

# ── worktree-awareness (gap-worktree-scoped-runs-consume-resources-but-produce-no-signal) ────────────
# The gate's job is "don't start a heavy op into a busy machine". But when the machine is busy BECAUSE
# of worktree scoped runs (node --test processes spawned inside linked worktrees), that load is
# DEFERRABLE — a worktree scoped run's completion updates nothing anyone waits on — while the MAIN
# repo's full-suite is the signal subagents actually wait for. The gate distinguishes the two so the
# main-repo suite is not PERMANENTLY blocked by worktree load (the resource-sink-with-no-signal
# deadlock: machine full, nobody producing the waited-for signal).
#
# caller_scope — is the CALLER the main repo, a linked worktree, or unknown (non-git)?
#   main:     git-dir == git-common-dir (the primary checkout)
#   worktree: git-dir != git-common-dir (a linked worktree)
#   unknown:  git unavailable (non-git copy) — fail-closed: no priority override
detect_caller_scope() {
  local git_dir common_dir gd cd
  git_dir="$(git rev-parse --git-dir 2>/dev/null || true)"
  common_dir="$(git rev-parse --git-common-dir 2>/dev/null || true)"
  if [ -z "${git_dir}" ] || [ -z "${common_dir}" ]; then echo "unknown"; return; fi
  case "${git_dir}" in /*) gd="${git_dir}" ;; *) gd="$(pwd -P)/${git_dir}" ;; esac
  case "${common_dir}" in /*) cd="${common_dir}" ;; *) cd="$(pwd -P)/${common_dir}" ;; esac
  if [ "${gd}" = "${cd}" ]; then echo "main"; else echo "worktree"; fi
}

# Linked-worktree paths (git worktree list --porcelain EXCLUDING the primary checkout). The primary is
# always the first entry; the main repo's OWN node --test processes are NOT worktree-sourced.
read_linked_worktree_paths() {
  git worktree list --porcelain 2>/dev/null | awk '
    /^worktree /{ if(!first){first=$2} else {print $2} }
  ' || true
}

# Count node --test (node) processes whose cwd is inside a linked worktree — the deferrable
# worktree-scoped load. The ## Contract measure (`ps ... | grep /quay-worktrees/`) is the path-derived
# equivalent: any node --test running from a linked worktree is worktree-scoped. cwd-based, not
# args-based, so a worktree node --test is detected even when its args do not spell the worktree path.
# Candidate pids from cmdline (host-independent — the old `pgrep -x node-MainThread` source was empty
# on hosts whose comm differs, so the worktree-vs-main distinction NEVER held).
read_worktree_node_tests() {
  local count=0 pid cmdline cwd
  local -a paths
  mapfile -t paths < <(read_linked_worktree_paths)
  if [ "${#paths[@]}" -eq 0 ]; then echo 0; return; fi
  # Filter to TEST processes (node --test / test-file) BEFORE the readlink — infra (mcp/serve/monitor)
  # is not worktree-scoped load, and skipping it keeps the readlink count small on a busy host.
  while IFS=$'\t' read -r pid cmdline; do
    [ -n "${pid:-}" ] || continue
    case "${cmdline}" in
      *--test*) : ;;
      *.test.mjs|*.test.js|*.test.ts|*.test.mts|*.test.cts|*_test.mjs|*_test.js) : ;;
      *) continue ;;
    esac
    cwd="$(readlink "/proc/${pid}/cwd" 2>/dev/null || true)"
    [ -n "${cwd}" ] || continue
    local p
    for p in "${paths[@]}"; do
      [ -n "${p}" ] || continue
      case "${cwd}" in
        "${p}"|"${p}"/*) count=$((count+1)); break ;;
      esac
    done
  done < <(list_node_cmdline)
  echo "${count}"
}

# ── apply readings (test-seam overrides honored) ───────────────────────────────────────────────────
cpu_stall="${RESOURCE_GATE_TEST_CPU_AVG10:-$(read_cpu_avg10)}"
# avg300 — the adaptive-concurrency signal (AC2). Its own test seam so cap-from-gate can be
# driven deterministically WITHOUT disturbing the avg10 verdict the gate's own GO/WAIT uses.
cpu_stall_avg300="${RESOURCE_GATE_TEST_CPU_AVG300:-$(read_cpu_avg300)}"
mem_avail_mb="${RESOURCE_GATE_TEST_MEM_AVAIL_MB:-$(read_mem_avail_mb)}"
# Test seam: the literal value "unmeasurable" forces the fail-closed path deterministically
# (simulates a missing /proc/pressure/cpu — kernel without PSI).
if [ "${RESOURCE_GATE_TEST_CPU_AVG10:-}" = "unmeasurable" ]; then cpu_stall=""; fi
if [ "${RESOURCE_GATE_TEST_CPU_AVG300:-}" = "unmeasurable" ]; then cpu_stall_avg300=""; fi
if [ "${RESOURCE_GATE_TEST_MEM_AVAIL_MB:-}" = "unmeasurable" ]; then mem_avail_mb=""; fi
swap_kb="${RESOURCE_GATE_TEST_SWAP_KB:-$(read_swap_kb)}"
swap_used_kb="${RESOURCE_GATE_TEST_SWAP_USED_KB:-$(swap_used_kb_reading)}"
load_avg="${RESOURCE_GATE_TEST_LOAD_OVERRIDE:-$(read_loadavg)}"
# Test seam: the literal value "unmeasurable" forces the fail-closed path deterministically
# (simulates a missing /proc/loadavg — the overload-window signal is required for a GO verdict,
# same reasoning as the CPU signal: a gate that silently opens when a signal is missing is a
# quietly-lying instrument).
if [ "${RESOURCE_GATE_TEST_LOAD_OVERRIDE:-}" = "unmeasurable" ]; then
  load_avg=""
fi
# gap-resource-gate-reads-lagging-loadavg-not-instantaneous-rd — the instantaneous run-queue
# components, read at the SAME instant as load_avg (one snapshot of one host state, not two readings
# seconds apart). Deterministic seams mirror every other reading's (RESOURCE_GATE_TEST_*), so a
# hermetic test can pin the printed/JSON values without depending on the host. ⛔ No verdict below
# reads procs_running / procs_blocked / runq — this step only RECORDS them (a criterion change must be
# driven by the component regression, not by this deployment). LINE BUDGET: this file is charged whole
# by sh-census-check.ts's zero-slack embeddedInterpreterLines ratchet ⇒ the four lines below are paid
# for EXACTLY by folding the three `unmeasurable` guards above 3→1 lines each (+2 saved each).
rq_read="$(awk '/^procs_running[ \t]/{r=$2} /^procs_blocked[ \t]/{b=$2} END{print (r==""?"unreadable":r) " " (b==""?"unreadable":b)}' /proc/stat 2>/dev/null || echo 'unreadable unreadable')"
procs_running="${RESOURCE_GATE_TEST_PROCS_RUNNING:-${rq_read%% *}}"
procs_blocked="${RESOURCE_GATE_TEST_PROCS_BLOCKED:-${rq_read##* }}"
runq="unreadable"; [[ "${procs_running}" =~ ^[0-9]+$ ]] && [[ "${procs_blocked}" =~ ^[0-9]+$ ]] && runq=$(( procs_running + procs_blocked ))
node_procs="${RESOURCE_GATE_TEST_NODE_PROCS:-$(read_node_procs)}"
# gap-systemd-run-cpuquota-scope-distorts-nproc — the OVERLOAD-WINDOW criterion compares the HOST-WIDE
# loadavg against a processor count, so it must use the HOST online CPU count, not the cgroup-scoped
# nproc. full-suite-runner.ts wraps the suite in `systemd-run --user --scope` with MemoryMax/TasksMax
# and (when explicitly overridden) CPUQuota. The DEFAULT since 人 2026-08-12 (gap-systemd-run-cancel-
# cpuquota-keep-memory-guardrail 持久修法) passes NO -p CPUQuota= ⇒ the cgroup has no CPU limit. The
# earlier 400% default made `nproc` read 4 on a 4-core host (equiv unlimited there) but became a REAL
# 4/16-core cap on multi-core hosts (CLAUDE.md 推论二). `nproc --all` reports the host online CPU
# count regardless of the caller's affinity/cgroup — still correct under any CPUQuota override (the
# QUAY_TEST_SYSTEMD_RUN_LIMITS seam can set CPUQuota=200%); RESOURCE_GATE_TEST_NPROC remains the
# deterministic test seam.
nproc_before="${RESOURCE_GATE_TEST_NPROC:-$(nproc --all 2>/dev/null || nproc 2>/dev/null || echo 1)}"
# ── own-cgroup readings (the DIRECT quantity behind the own-cgroup-idle verdict) ───────────────────
# OWN_PSI_LIMIT: own `some avg10` below this band ⇒ this cgroup was stalled for <1% of the last 10 s,
# i.e. it is not waiting on CPU. It is a band constant with an env override (like CPU_LIMIT), NOT a
# host-derived literal. OWN_IDLE_ENABLE=0 is the kill-switch: it restores the host-only verdict
# without editing the script (and is printed, so a disabled mechanism is never silent).
own_psi_limit="${RESOURCE_GATE_OWN_PSI_LIMIT:-1}"
own_idle_enable="${RESOURCE_GATE_OWN_IDLE:-1}"
own_cgroup_dir="${RESOURCE_GATE_TEST_CGROUP_DIR:-/sys/fs/cgroup$(own_cgroup_path)}"
own_psi="$(read_own_cpu_psi "${own_cgroup_dir}")"
own_cpu_max="$(read_own_cpu_max "${own_cgroup_dir}")"
# ── envelope isolation (gap-ci-suite-host-parity-root-container AC4) ────────────────────────────
# `/proc/loadavg` is HOST-WIDE and is NOT namespaced: a caller inside a cpuset-capped container (the
# CI runner: --cpuset-cpus=0-31) reads the SHARED host's run-queue as if it were its own, so the host
# aggregate is a PROXY for OTHER callers' load (硬规则 4b). The DIRECT quantity for "how many cores
# may THIS caller run on" is `nproc` (sched_getaffinity), which the runner's cpuset narrows to 32,
# while `nproc --all` (used as the load window's denominator) still reports the host's 128. When the
# two disagree, the caller is inside a narrower envelope and the host loadavg cannot veto it.
affinity_nproc="$(nproc 2>/dev/null || true)"
# RESOURCE_GATE_TEST_ENVELOPE — deterministic seam: "1"/"0" forces the arm (same convention as the
# CPU/MEM/LOAD seams) because the CI host IS the isolated envelope and the other tests pin WAIT.
case "${RESOURCE_GATE_TEST_ENVELOPE:-}" in 1) envelope_isolated=1 ;; 0) envelope_isolated=0 ;; *) envelope_isolated=0; [ -n "${affinity_nproc}" ] && [ "${affinity_nproc}" -lt "${nproc_before}" ] && envelope_isolated=1 ;; esac
# ── CROSS-LAYER total budget (process-budget.sh; moved ABOVE the verdict so an envelope-isolated
#    caller can be judged on its OWN budget instead of the shared host's loadavg proxy) ────────────
budget_report="$(bash "${SCRIPT_DIR}/process-budget.sh" 2>/dev/null || true)"
budget_total="$(printf '%s\n' "${budget_report}" | sed -n 's/^total_budget=//p')"
budget_in_use="$(printf '%s\n' "${budget_report}" | sed -n 's/^in_use=//p')"
budget_available="${RESOURCE_GATE_TEST_BUDGET_AVAILABLE:-$(printf '%s\n' "${budget_report}" | sed -n 's/^available=//p')}"
if [ -n "${RESOURCE_GATE_TEST_ORPHANS:-}" ]; then
  orphan_list="${RESOURCE_GATE_TEST_ORPHANS}"
else
  orphan_list="$(read_orphans)"
fi
# worktree-awareness (gap-worktree-scoped-runs-consume-resources-but-produce-no-signal) readings.
# Both have deterministic test seams (the unit test drives the AC2 priority rule without needing real
# worktrees or real node --test processes).
caller_scope="${RESOURCE_GATE_TEST_CALLER_SCOPE:-$(detect_caller_scope)}"
worktree_node_tests="${RESOURCE_GATE_TEST_WORKTREE_NODE_TESTS:-$(read_worktree_node_tests)}"
# ── dual-read self-check (gap-node-mainthread-comm-literal-host-dependent, AC1b) ─────────────────────
# The comm literal is host-dependent, so the gate NEVER trusts it as the enumeration source — but it
# IS cross-read against the cmdline candidate count to DETECT a host whose comm differs (the boheidc
# shape): comm_count==0 && cmdline_count>0 ⇒ the old literal silently reads 0 ⇒ report INSTRUMENT
# FAILURE (a reader must never misread "0" as "machine idle"). "Reading the relationship", not the
# literal — no knowledge of the correct comm required, works across machines/Node versions. Seams
# override both sides for deterministic tests:
#   RESOURCE_GATE_TEST_COMM_COUNT    — override the comm exact-match count (integer)
#   RESOURCE_GATE_TEST_CMDLINE_COUNT — override the cmdline node-candidate count (integer)
comm_count="${RESOURCE_GATE_TEST_COMM_COUNT:-$(count_comm_node_mainthread)}"
cmdline_count="${RESOURCE_GATE_TEST_CMDLINE_COUNT:-$(list_node_cmdline_pids | wc -l)}"
instrument_failure=0
if [ "${comm_count}" -eq 0 ] && [ "${cmdline_count}" -gt 0 ]; then
  instrument_failure=1
fi

# ── invariant: nproc must not change between the before-read and the after-read ─────────────────────
# The host-CPU read (nproc --all, see the comment at nproc_before) must be stable within one gate
# invocation — the same before/after identity check as the scoped read it replaced.
nproc_after="$(nproc --all 2>/dev/null || nproc 2>/dev/null || echo 1)"
nproc_invariant="ok"
if [ "${nproc_after}" != "${nproc_before}" ]; then
  nproc_invariant="CHANGED (${nproc_before} → ${nproc_after})"
fi

# ── verdicts ───────────────────────────────────────────────────────────────────────────────────────
cpu_wait=0
mem_wait=0
if [ -z "${cpu_stall}" ] || ! awk -v v="$cpu_stall" 'BEGIN{exit !(v ~ /^[0-9]+(\.[0-9]+)?$/)}'; then
  # /proc/pressure/cpu unreadable (kernel < 4.20, no PSI) — FAIL CLOSED. A gate that silently opens
  # when its signal is unmeasurable is a quietly-lying instrument (the exact class this task exists
  # to kill). The operator must resolve why the structural signal is missing before running heavy ops.
  cpu_stall="UNMEASURABLE"
  cpu_wait=1
elif awk -v v="$cpu_stall" -v l="$CPU_LIMIT" 'BEGIN{exit !(v >= l)}'; then
  cpu_wait=1
fi
if [ -z "${mem_avail_mb}" ] || ! awk -v v="$mem_avail_mb" 'BEGIN{exit !(v ~ /^[0-9]+$/)}'; then
  # free -m unreadable — fail closed (same reasoning as the CPU guard above).
  mem_avail_mb="UNMEASURABLE"
  mem_wait=1
elif awk -v v="$mem_avail_mb" -v l="$MEM_LIMIT_MB" 'BEGIN{exit !(v < l)}'; then
  mem_wait=1
fi

# ── load-average verdict (the OVERLOAD-WINDOW supplementary criterion, AC3) ───────────────────────────
# load_wait=1 when load >= nproc × LOAD_OVER_FACTOR — the machine is in an overload window even if
# PSI some avg10 is still below the CPU limit (round-232: load 11.76 / nproc 4, PSI 8.27 < 60, old
# gate GO). Unmeasurable load fails closed (same reasoning as the CPU guard).
load_wait=0
if [ -z "${load_avg}" ] || ! awk -v v="$load_avg" 'BEGIN{exit !(v ~ /^[0-9]+(\.[0-9]+)?$/)}'; then
  load_avg="UNMEASURABLE"
  load_wait=1
elif awk -v v="$load_avg" -v n="$nproc_before" -v f="$LOAD_OVER_FACTOR" 'BEGIN{exit !(v >= n*f)}'; then
  load_wait=1
fi

# Swap label — TEXT TELEMETRY (⛔ no verdict input; it is printed on the nproc/node_procs line). Total
# beside used, because one number could not tell "no swap area" (swap=0) from "swap exhausted" — the
# two states an operator must be able to diagnose. `unreadable` stays `unreadable` (never 0).
swap_used_label="unreadable"; case "${swap_used_kb:-}" in ''|*[!0-9]*) : ;; *) swap_used_label="$((swap_used_kb / 1024))MB" ;; esac
swap_label="swap=0"; if [ "${swap_kb:-0}" != "0" ]; then swap_label="swap=$((swap_kb / 1024))MB(used=$swap_used_label)"; fi

# ── AC2 priority override (main-repo full suite vs worktree scoped load) ────────────────────────────
# When the MAIN repo's full suite asks the gate (--main-repo-priority) and the machine's load is
# dominated by WORKTREE-sourced node --test processes (deferrable — a worktree scoped run whose
# completion updates nothing anyone waits on), the main-repo suite is ALLOWED to proceed despite a
# CPU-WAIT (and a load-WAIT — worktree-sourced load is exactly what pushes load average high):
# blocking it re-creates the deadlock this task exists to kill (machine full, no signal). Three
# guards keep the override safe:
#   1. PRIORITY=1 — the caller must OPT IN (the full-suite-runner passes it for the main repo only);
#   2. caller_scope = main — a worktree full-suite caller is itself deferrable (no override);
#   3. the gate's structural CPU, memory and load readings must be evaluable; PSI magnitude itself is
#      not an admission ceiling. A single saturated task can produce high PSI while the host retains
#      substantial idle capacity (observed 77% idle on 128 CPUs); a future suite scope does not exist yet.
# mem_wait is NEVER overridden — running out of RAM is an OOM cliff, not a deferrable load.
# The unrelated loop-shipping flake remains covered by load_wait when its load is not worktree-sourced.
priority_override=0
if [ "${PRIORITY}" = "1" ] && [ "${caller_scope}" = "main" ] && [ "${MODE}" = "full-suite" ] && \
   [ "${mem_wait}" = "0" ] && [ "${cpu_stall}" != "UNMEASURABLE" ] && [ "${load_avg}" != "UNMEASURABLE" ] && \
   awk -v v="${worktree_node_tests}" -v m="${WORKTREE_LOAD_MIN}" 'BEGIN{exit !(v ~ /^[0-9]+$/ && v >= m)}'; then
  priority_override=1
fi

# ── own-cgroup-idle (har规则 4b: the aggregate is a proxy, this cgroup's PSI is the direct mean) ────
# Fires ONLY when the host aggregate is above the limit (cpu_wait=1) and mem/load are fine (their
# verdicts keep their existing meaning — this branch never overrides mem_wait or load_wait) AND this
# cgroup's own PSI is in the idle band AND the instantaneous run-queue is below the host CPU count
# AND the cgroup is not being throttled right now. ⛔ `unreadable`/`not-evaluated` never count as idle
# (硬规则 3b). own_throttle is sampled only on the candidate path — the common case pays nothing.
own_idle=0
own_throttle="not-evaluated"
own_nr_throttled_before="not-evaluated"
own_nr_throttled_after="not-evaluated"
own_nr_throttled_delta="not-evaluated"
if [ "${own_idle_enable}" = "1" ] && [ "${cpu_wait}" = "1" ] && [ "${mem_wait}" = "0" ] && [ "${load_wait}" = "0" ] && \
   awk -v v="${own_psi}" -v l="${own_psi_limit}" 'BEGIN{exit !(v ~ /^[0-9]+(\.[0-9]+)?$/ && v < l)}' && \
   awk -v v="${runq}" -v n="${nproc_before}" 'BEGIN{exit !(v ~ /^[0-9]+$/ && v < n)}'; then
  IFS='|' read -r own_throttle own_nr_throttled_before own_nr_throttled_after own_nr_throttled_delta \
    <<< "$(read_own_throttle "${own_cgroup_dir}" "${own_cpu_max}")"
  case "${own_throttle}" in throttling|unreadable|not-evaluated) : ;; *) own_idle=1 ;; esac
fi

# ── suite-slot reading (gap-fanin-suite-two-slot-canary AC1/AC4) ───────────────────────────────────
# The gate READS the SAME S the bash suite lock and the TS slot/lane readers read, from the SAME
# canonical (suite-slot-lib.sh), and reports the value AND its source: `S=<n> source=<seam|file|knob|
# default> base=<path> held=<other suites> own=<this tree> free=<free slots> verdict=<GO|WAIT>`.
# READ ONLY: the probe never acquires a slot. A missing/never-used base reads free (no fabricated
# holder). "own" is subtracted so the suite that already holds its slot does not refuse itself.
suite_slots_line="$(suite_slot_admission "${FULL_SUITE_LOCK_FILE:-$(suite_slot_base)}")"

# ── verdict determination (shared by text + JSON output) ──────────────────────────────────────────
# Host CPU PSI is a latency/contestion observation, not an admission veto by itself: `some avg10`
# means at least one runnable task was stalled, not that the whole machine ran out of cores. Admission
# hard stops remain unmeasurable PSI/load/memory, low available memory, and the load-overload window.
# The caller cgroup is recorded for attribution only; before the suite starts it is NOT the future
# suite scope and cannot predict that scope's PSI/throttling. Full-suite-runner applies the declared
# systemd scope to the suite after this host-capacity admission decision.
load_threshold="$(awk -v n="$nproc_before" -v f="$LOAD_OVER_FACTOR" 'BEGIN{printf "%.0f", n*f}')"
VERDICT=""; REASON=""; CLASSIFICATION=""
if [ "$priority_override" = "1" ]; then
  VERDICT="GO"; CLASSIFICATION="main-repo-priority"
  printf -v REASON '=> GO: 主仓 full-suite 优先——已观测的 worktree 测试负载可延后（%s node --test）；内存充足，suite 并发仍受共享预算约束' "$worktree_node_tests"
elif [ "$cpu_stall" = "UNMEASURABLE" ]; then
  VERDICT="WAIT"; CLASSIFICATION="cpu-pressure-unreadable"
  REASON='=> WAIT: 无法读取 /proc/pressure/cpu；资源压力仪器未评估，按 fail-closed 处理'
elif [ "$mem_wait" = 1 ]; then
  VERDICT="WAIT"; CLASSIFICATION="memory-pressure"
  # ⚠️ The swap value appears ONLY in this REASON wording (attribution: "no swap area" vs "swap finite,
  # used=…"). It does NOT choose the verdict — the WAIT is already decided by mem_avail above, and the
  # 0-vs-full pair in resource-gate-s02.test.mjs pins that both give classification=memory-pressure.
  if [ "${swap_kb:-0}" = "0" ]; then printf -v REASON '=> WAIT: 内存不足（mem_avail < %sMB）。swap=0，OOM 是悬崖不是斜坡' "$MEM_LIMIT_MB"; else printf -v REASON '=> WAIT: 内存不足（mem_avail < %sMB，swap 有限 used=%s）；等待可用内存恢复' "$MEM_LIMIT_MB" "$swap_used_label"; fi
elif [ "$load_wait" = 1 ]; then
  # ENVELOPE-ISOLATED caller (narrow cpuset): the host loadavg is OTHER callers' queue, not this
  # one's capacity. Admit it ONLY on positives — its own budget must be readable AND free, and its
  # own cgroup must be sampled as not-throttling. `unreadable`/`not-evaluated`/`throttling` all keep
  # the WAIT (硬规则 3b: an unread quantity never counts as idle, and WAIT is never turned green by
  # absence). mem_wait has already been decided above and is NEVER overridden here.
  if [ "$envelope_isolated" = "1" ] && [ "$load_avg" != "UNMEASURABLE" ] && \
     awk -v v="${budget_available:-}" 'BEGIN{exit !(v ~ /^[0-9]+$/ && v > 0)}'; then
    IFS='|' read -r env_throttle _ _ _ <<< "$(read_own_throttle "${own_cgroup_dir}" "${own_cpu_max}")"
    if [ "$env_throttle" = "ok" ] || [ "$env_throttle" = "not-limited" ]; then
      VERDICT="GO"; CLASSIFICATION="envelope-isolated-own-budget-idle"
      printf -v REASON '=> GO: caller is inside a hard cgroup envelope (affinity %s < nproc --all=%s); host load %.2f is the SHARED host queue, while this caller budget_available=%s and nr_throttled is not increasing (own_throttle=%s) — ⛔ not a host-load veto' "$affinity_nproc" "$nproc_before" "$load_avg" "$budget_available" "$env_throttle"
    else
      VERDICT="WAIT"; CLASSIFICATION="overload-window"
      printf -v REASON '=> WAIT: envelope-isolated caller could not prove it is idle (own_throttle=%s, budget_available=%s)' "$env_throttle" "${budget_available:-unreadable}"
    fi
  elif [ "$load_avg" = "UNMEASURABLE" ]; then
    VERDICT="WAIT"; CLASSIFICATION="overload-window"; REASON='=> WAIT: 无法读取 /proc/loadavg；过载窗口未评估，按 fail-closed 处理'
  else
    VERDICT="WAIT"; CLASSIFICATION="overload-window"
    printf -v REASON '=> WAIT: 过载窗口（load %.2f >= nproc×%s≈%s）' "$load_avg" "$LOAD_OVER_FACTOR" "$load_threshold"
  fi
else
  VERDICT="GO"
  if [ "$cpu_wait" = "1" ]; then
    CLASSIFICATION="host-psi-high-capacity-available"
    printf -v REASON '=> GO: host PSI avg10=%s >= %s is observational; MemAvailable=%sMB, load=%.2f < %.0f, shared concurrency budget governs suite parallelism' \
      "$cpu_stall" "$CPU_LIMIT" "$mem_avail_mb" "$load_avg" "$load_threshold"
  else
    CLASSIFICATION="capacity-available"
    REASON='=> GO: 内存与 host load 均在准入范围内；suite 并发由共享预算约束'
  fi
fi
# --suite-admission (AC4): an exhausted slot budget REFUSES the caller — "拒绝" means WAIT, never a
# silent GO. The host-capacity verdict above is NOT weakened (a GO there can still be refused here);
# a WAIT there is never turned green by a free slot.
if [ "$SUITE_ADMISSION" = "1" ] && [ "${suite_slots_line##*verdict=}" = "WAIT" ]; then VERDICT="WAIT"; CLASSIFICATION="suite-slots-exhausted"; printf -v REASON '=> WAIT: no suite slot for this caller — %s (configured S suites already running; queue on the single-flight lock instead of starting a (S+1)-th suite)' "$suite_slots_line"; fi

# ── --json: ONE structured JSON document on stdout (AC99 — the System view's machine-readable
#    interface). load_threshold is nproc × LOAD_OVER_FACTOR computed INSIDE the mechanism — AC3:
#    never a literal host-derived number. Report mode's text output is suppressed in this branch. ──
if [ "$JSON" = "1" ]; then
  RG_CPU_STALL="$cpu_stall" RG_CPU_STALL_AVG300="${cpu_stall_avg300:-}" RG_CPU_LIMIT="$CPU_LIMIT" \
  RG_MEM_AVAIL_MB="$mem_avail_mb" RG_MEM_LIMIT_MB="$MEM_LIMIT_MB" \
  RG_LOAD_AVG="$load_avg" RG_LOAD_THRESHOLD="$load_threshold" RG_LOAD_OVER_FACTOR="$LOAD_OVER_FACTOR" RG_PROCS_RUNNING="$procs_running" RG_PROCS_BLOCKED="$procs_blocked" RG_RUNQ="$runq" \
  RG_NPROC="$nproc_before" RG_NODE_PROCS="$node_procs" RG_SWAP_KB="${swap_kb:-0}" RG_SWAP_USED_KB="${swap_used_kb:-unreadable}" \
  RG_NPROC_INVARIANT="$nproc_invariant" RG_COMM_COUNT="$comm_count" RG_CMDLINE_COUNT="$cmdline_count" \
  RG_INSTRUMENT_FAILURE="${instrument_failure:-0}" RG_BUDGET_TOTAL="${budget_total:-}" \
  RG_BUDGET_IN_USE="${budget_in_use:-}" RG_BUDGET_AVAILABLE="${budget_available:-}" \
  RG_WORKTREE_NODE_TESTS="$worktree_node_tests" RG_CALLER_SCOPE="$caller_scope" RG_WORKTREE_LOAD_MIN="$WORKTREE_LOAD_MIN" RG_WORKTREE_PRIORITY_CEILING="$WORKTREE_PRIORITY_CEILING" \
  RG_ORPHANS="${orphan_list:-}" RG_PRIORITY_OVERRIDE="${priority_override:-0}" \
  RG_CPU_WAIT="${cpu_wait:-0}" RG_MEM_WAIT="${mem_wait:-0}" RG_LOAD_WAIT="${load_wait:-0}" \
  RG_GATE_TIMESTAMP="$GATE_TIMESTAMP" RG_GATE_PID="$GATE_PID" \
  RG_OWN_CGROUP_DIR="$own_cgroup_dir" RG_OWN_CPU_MAX="$own_cpu_max" RG_OWN_PSI="$own_psi" RG_OWN_PSI_LIMIT="$own_psi_limit" RG_ENVELOPE_ISOLATED="$envelope_isolated" RG_OWN_CPUSET_CORES="${affinity_nproc:-}" \
  RG_OWN_THROTTLE="$own_throttle" RG_OWN_NR_BEFORE="$own_nr_throttled_before" RG_OWN_NR_AFTER="$own_nr_throttled_after" RG_OWN_NR_DELTA="$own_nr_throttled_delta" \
  RG_OWN_IDLE="$own_idle" RG_OWN_IDLE_ENABLE="$own_idle_enable" \
  RG_VERDICT="$VERDICT" RG_CLASSIFICATION="$CLASSIFICATION" RG_REASON="$REASON" RG_SUITE_SLOTS="$suite_slots_line" RG_SUITE_ADMISSION="$SUITE_ADMISSION" python3 - <<'PYEOF'
import json, os
def num(v):
    if v is None or v == "" or v == "UNMEASURABLE": return None
    try: return float(v)
    except ValueError: return None
def num_int(v):
    if v is None or v in ("", "unreadable", "not-evaluated", "counter-reset"): return None
    try: return int(v)
    except ValueError: return None
note = None
if os.environ.get("RG_INSTRUMENT_FAILURE") == "1":
    note = ("comm 字面量 node-MainThread 恒 0 但 cmdline 见 %s 个 node 进程 —— comm 是宿主/Node 版本相关的（本机 comm 为 MainThread）; 读数以 cmdline 为准，勿按 comm 判空" % os.environ.get("RG_CMDLINE_COUNT", "?"))
orphans = [o for o in os.environ.get("RG_ORPHANS", "").replace(";", "\n").split("\n") if o.strip()]
print(json.dumps({
    "gate_timestamp": os.environ.get("RG_GATE_TIMESTAMP"), "gate_pid": num_int(os.environ.get("RG_GATE_PID")),
    "cpu_stall_avg10": num(os.environ.get("RG_CPU_STALL")),
    "cpu_stall_avg300": num(os.environ.get("RG_CPU_STALL_AVG300")),
    "cpu_limit": num(os.environ.get("RG_CPU_LIMIT")),
    "mem_avail_mb": num(os.environ.get("RG_MEM_AVAIL_MB")),
    "mem_limit_mb": num(os.environ.get("RG_MEM_LIMIT_MB")),
    "loadavg": num(os.environ.get("RG_LOAD_AVG")),
    "load_threshold": num_int(os.environ.get("RG_LOAD_THRESHOLD")),
    "load_over_factor": num(os.environ.get("RG_LOAD_OVER_FACTOR")),
    # gap-resource-gate-reads-lagging-loadavg-not-instantaneous-rd — the instantaneous run-queue
    # components beside the lagging loadavg (null = /proc/stat unreadable, never 0). Telemetry only:
    # no verdict field below is derived from them.
    "procs_running": num_int(os.environ.get("RG_PROCS_RUNNING")), "procs_blocked": num_int(os.environ.get("RG_PROCS_BLOCKED")), "runq": num_int(os.environ.get("RG_RUNQ")),
    "nproc": num_int(os.environ.get("RG_NPROC")),
    "node_procs": num_int(os.environ.get("RG_NODE_PROCS")),
    "swap_kb": num_int(os.environ.get("RG_SWAP_KB")),
    # gap-resource-gate-swap-telemetry-not-veto — swap USAGE beside the capacity (null = unreadable,
    # ⛔ never 0). TELEMETRY ONLY: `verdict`/`classification` below are computed without these fields.
    "swap_used_kb": num_int(os.environ.get("RG_SWAP_USED_KB")),
    "nproc_invariant": os.environ.get("RG_NPROC_INVARIANT"),
    "node_comm_mainthread": num_int(os.environ.get("RG_COMM_COUNT")),
    "node_cmdline_procs": num_int(os.environ.get("RG_CMDLINE_COUNT")),
    "instrument_failure": num_int(os.environ.get("RG_INSTRUMENT_FAILURE")),
    "instrument_failure_note": note,
    "total_budget": num_int(os.environ.get("RG_BUDGET_TOTAL")),
    "budget_in_use": num_int(os.environ.get("RG_BUDGET_IN_USE")),
    "budget_available": num_int(os.environ.get("RG_BUDGET_AVAILABLE")),
    "worktree_node_tests": num_int(os.environ.get("RG_WORKTREE_NODE_TESTS")),
    "caller_scope": os.environ.get("RG_CALLER_SCOPE"),
    "worktree_load_min": num_int(os.environ.get("RG_WORKTREE_LOAD_MIN")),
    "cpu_psi_observation_ceiling": num(os.environ.get("RG_WORKTREE_PRIORITY_CEILING")),
    "cpu_psi_extreme_observed": None if num(os.environ.get("RG_CPU_STALL")) is None else num(os.environ.get("RG_CPU_STALL")) >= num(os.environ.get("RG_WORKTREE_PRIORITY_CEILING")),
    "orphans": orphans,
    "priority_override": num_int(os.environ.get("RG_PRIORITY_OVERRIDE")),
    "cpu_wait": num_int(os.environ.get("RG_CPU_WAIT")),
    "mem_wait": num_int(os.environ.get("RG_MEM_WAIT")),
    "load_wait": num_int(os.environ.get("RG_LOAD_WAIT")),
    # gap-resource-gate-host-psi-starves-idle-workspace — the DIRECT own-cgroup reading beside the
    # host aggregate. own_cpu_stall_avg10 is null when unreadable (never 0). own_idle=1 is the
    # independent reason: host aggregate above the limit but this cgroup is not stalling, so
    # cpu_wait stays 1 (it is the HOST band) while verdict=GO. A reader that only looks at
    # cpu_wait would misread this row — hence own_idle/own_throttled exist as separate fields.
    "cgroup_role": "gate-caller",
    "own_cgroup": os.environ.get("RG_OWN_CGROUP_DIR"), "own_cpu_max": os.environ.get("RG_OWN_CPU_MAX"), "envelope_isolated": num_int(os.environ.get("RG_ENVELOPE_ISOLATED")), "own_cpuset_cores": num_int(os.environ.get("RG_OWN_CPUSET_CORES")),
    "own_cpu_stall_avg10": num(os.environ.get("RG_OWN_PSI")),
    "own_psi_limit": num(os.environ.get("RG_OWN_PSI_LIMIT")),
    "own_throttled": os.environ.get("RG_OWN_THROTTLE"),
    "own_nr_throttled_before": num_int(os.environ.get("RG_OWN_NR_BEFORE")),
    "own_nr_throttled_after": num_int(os.environ.get("RG_OWN_NR_AFTER")),
    "own_nr_throttled_delta": num_int(os.environ.get("RG_OWN_NR_DELTA")),
    "own_idle": num_int(os.environ.get("RG_OWN_IDLE")),
    "own_idle_enabled": num_int(os.environ.get("RG_OWN_IDLE_ENABLE")),
    "classification": os.environ.get("RG_CLASSIFICATION"),
    "verdict": os.environ.get("RG_VERDICT"),
    # gap-fanin-suite-two-slot-canary AC1/AC4 — the suite-slot reading (S with its SOURCE) and whether
    # this invocation's verdict included the optional slot admission. `suite_slots` is a parsed map
    # (S/source/base/held/own/free/verdict); `suite_admission` is 1 iff --suite-admission was passed.
    "suite_slots": {k: (int(v) if k in ("S", "held", "own", "free") and v.isdigit() else v) for k, v in (p.split("=", 1) for p in os.environ.get("RG_SUITE_SLOTS", "").split(" ") if "=" in p)},
    "suite_admission": num_int(os.environ.get("RG_SUITE_ADMISSION")),
    "reason": os.environ.get("RG_REASON"),
}, ensure_ascii=False))
PYEOF
  # text mode is skipped in --json; fall through to the shared exit-code logic below
  # (report mode 0; full-suite mode 0=GO / 1=WAIT).
else
  # ── output: invocation identity, readings, then the verdict line (text parser labels stay stable) ──
printf 'gate_timestamp=%s gate_pid=%s\n' "$GATE_TIMESTAMP" "$GATE_PID"
if [ "$cpu_stall" = "UNMEASURABLE" ]; then
  printf 'cpu_stall(some avg10)=%s  [limit %s]   %s\n' "$cpu_stall" "$CPU_LIMIT" "WAIT"
else
  printf 'cpu_stall(some avg10)=%.2f  [observation band < %s]   %s\n' \
    "$cpu_stall" "$CPU_LIMIT" "$([ "$cpu_wait" = 1 ] && echo OBSERVE || echo ok)"
fi
# avg300 line — consumed by cap-from-gate (adaptive concurrency). Stable field name for the parser.
if [ -z "${cpu_stall_avg300}" ]; then
  printf 'cpu_stall(some avg300)=UNMEASURABLE\n'
else
  printf 'cpu_stall(some avg300)=%.2f\n' "$cpu_stall_avg300"
fi
printf 'mem_avail=%sMB             [limit %s] %s\n' \
  "$mem_avail_mb" "$MEM_LIMIT_MB" "$([ "$mem_wait" = 1 ] && echo WAIT || echo ok)"
# loadavg line — the OVERLOAD-WINDOW supplementary reading (AC3). Stable field name for parsers
# (cap-from-gate reads it via report mode so the cap's observation stays in sync with the gate).
load_threshold="$(awk -v n="$nproc_before" -v f="$LOAD_OVER_FACTOR" 'BEGIN{printf "%.0f", n*f}')"
if [ "$load_avg" = "UNMEASURABLE" ]; then
  printf 'loadavg=%s             [limit nproc×%s≈%s] %s\n' "$load_avg" "$LOAD_OVER_FACTOR" "$load_threshold" "WAIT"
else
  printf 'loadavg=%.2f             [limit nproc×%s≈%s] %s\n' \
    "$load_avg" "$LOAD_OVER_FACTOR" "$load_threshold" "$([ "$load_wait" = 1 ] && echo WAIT || echo ok)"
fi
printf 'nproc=%s  node_procs=%s  %s  [nproc-invariant %s]\n' \
  "$nproc_before" "$node_procs" "$swap_label" "$nproc_invariant"
# own-cgroup lines (gap-resource-gate-host-psi-starves-idle-workspace) — printed beside the host
# aggregate above so the two readings a verdict is built from are BOTH visible. `own_throttled`
# says `not-evaluated` when the candidate path did not run (honest: not the same as "ok").
if [ "$own_psi" = "unreadable" ]; then
  printf 'own_cpu_psi(some avg10)=%s  [own-idle band < %s]  not-idle\n' "$own_psi" "$own_psi_limit"
else
  printf 'own_cpu_psi(some avg10)=%.2f  [own-idle band < %s] %s\n' \
    "$own_psi" "$own_psi_limit" "$([ "$own_idle" = 1 ] && echo own-idle || echo not-idle)"
fi
printf 'cgroup_role=gate-caller own_cgroup=%s  own_throttled=%s  own_idle_enabled=%s own_cpu_max="%s" nr_throttled_before=%s nr_throttled_after=%s nr_throttled_delta=%s envelope_isolated=%s own_cpuset_cores=%s  [telemetry only; suite scope is created after admission]\n' \
  "$own_cgroup_dir" "$own_throttle" "$own_idle_enable" "$own_cpu_max" "$own_nr_throttled_before" "$own_nr_throttled_after" "$own_nr_throttled_delta" "$envelope_isolated" "${affinity_nproc:-unreadable}"
# gap-resource-gate-reads-lagging-loadavg-not-instantaneous-rd — the INSTANTANEOUS run-queue
# components, printed beside the lagging loadavg line above. INFORMATIONAL, and the line says so:
# unlike the cpu_stall/mem_avail/loadavg lines it carries NO WAIT/ok marker, and nothing below reads
# it — the verdict and the exit code are computed without these values (AC2's negative control).
printf 'runq(R+D)=%s  procs_running=%s  procs_blocked=%s   [instantaneous /proc/stat; informational — no verdict]\n' "$runq" "$procs_running" "$procs_blocked"
# Suite-slot reading (AC1: the gate reads the SAME S — with its SOURCE — that the bash suite lock and
# the TS slot/lane readers read). `verdict=WAIT` here only changes the gate's exit code when
# --suite-admission was passed; the line is informational otherwise.
printf 'suite_slots %s  [S from suite-slot-lib.sh; held = OTHER suites, own = this process tree]\n' "$suite_slots_line"
printf 'node_comm_mainthread=%s  node_cmdline_procs=%s  [dual-read self-check: %s]\n' \
  "$comm_count" "$cmdline_count" "$([ "${instrument_failure}" = "1" ] && echo INSTRUMENT-FAILURE || echo ok)"
if [ "${instrument_failure}" = "1" ]; then
  printf 'instrument_failure: comm 字面量 node-MainThread 恒 0 但 cmdline 见 %s 个 node 进程 —— comm 是宿主/Node 版本相关的（本机 comm=MainThread）; 读数以 cmdline 为准，勿按 comm 判空\n' "$cmdline_count"
fi
# The per_suite_lane_budget accounting line stays DELETED — the MAIN lane budget is a PURE computation
# (gap-suite-budget-oversubscribe, human 14:4xZ 修正方向 — (b) 认领制/(c) 锁发配额 均被否, zero new runtime
# state): defaultLaneCount()/default_concurrency_formula() derive max(1, floor(nproc × oversub / S)),
# so this gate does not carry per-suite lane accounting either. The gate's machine-health thresholds
# stay ABSOLUTE (a genuinely overloaded machine must WAIT regardless of slot count); the S/oversub knobs
# are read live by full-suite-runner.ts's concurrentSuiteSlots()/defaultLaneCount() and test.sh's
# serial_lowconc_host_default / default_concurrency_formula.
printf 'total_budget=%s  budget_in_use=%s  budget_available=%s  [cross-layer budget authority: process-budget.sh]\n' \
  "${budget_total:-unreadable}" "${budget_in_use:-unreadable}" "${budget_available:-unreadable}"
# AC1 (gap-worktree-scoped-runs-consume-resources-but-produce-no-signal) — the observable worktree
# signal: how many node --test processes are running from linked worktrees right now + who is asking.
# Report mode always prints this; waiters read it instead of guessing why the machine is loaded.
printf 'worktree_node_tests=%s  caller_scope=%s\n' "$worktree_node_tests" "$caller_scope"

if [ -n "${orphan_list}" ]; then
  # Accept both newline-separated (real read_orphans) and semicolon-separated (test seam).
  printf '%s\n' "${orphan_list//;/$'\n'}" | while IFS= read -r o; do
    [ -n "$o" ] || continue
    printf 'orphan_node: %s\n' "$o"
  done
fi

if [ "$priority_override" = "1" ]; then
  printf 'worktree_priority: ON (main-repo full suite — worktree scoped load %s node --test is deferrable)\n' \
    "$worktree_node_tests"
fi

# ── verdict line ───────────────────────────────────────────────────────────────────────────────────
printf '%s\n' "$REASON"

if [ "$mem_wait" = 1 ] && [ "$MODE" = "full-suite" ]; then
  # AC6: when memory is short, refuse the full suite AND print the current top-5 RSS processes —
  # the OOM killer picks the biggest, which is usually the inner/outer session itself.
  echo "== RSS top-5 (AC6: OOM killer 的目标 — claude 会话 RSS 424-793MB) =="
  ps -eo pid,ppid,rss,comm --sort=-rss 2>/dev/null | head -6
fi
fi  # end else (text mode); --json branch emitted above

# ── exit code: report mode always 0; gate mode follows the single VERDICT source ────────────────────
if [ "$MODE" = "full-suite" ]; then
  [ "$VERDICT" = "GO" ]
  exit $?
fi
exit 0
