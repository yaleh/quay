#!/usr/bin/env bash
# Mutation case for test-group-downgrade-check (gap-test-group-downgrade-no-guard, AC2/AC3).
# Fixture: a temp git repo whose scripts/test.sh declares a one-file glob, with a test file at HEAD
# declaring `// @test-group engine`. The enforcement baseline = the commit that adds the engine test.
# Demonstrates BOTH the RED and GREEN states with REAL git operations:
#   GREEN — no downgrade (clean) → the checker exits 0.
#   INJECT (uncommitted) — working-tree engine→serial, not committed → the checker MUST go RED
#     (no commit message can carry the reason yet).
#   INJECT (committed) — commit the same downgrade WITHOUT the marker → the checker MUST go RED.
#   LEGIT (fresh fixture) — commit the downgrade WITH the `@test-group-downgrade` marker → GREEN.
#   NEW-FILE (fresh fixture) — a NEW file created directly with a target group is NOT a downgrade.
# The LEGIT/NEW-FILE cases run on a FRESH fixture: a prior unmarked downgrade in the same history
# legitimately stays red (each unmarked default-set escape is a violation) and would mask a later
# GREEN, so the sanctioned case must not share history with a deliberate RED case.
#
# ── THREE-VALUED (2026-12-16, task gap-ac265-develop-ci-third-regression-host-red-set AC7) ────────
# The checker has THREE answers: 0 = no downgrade, 1 = a violation, 3 = NOT-EVALUATED (it could not
# read a rev snapshot — gap-ac265-develop-ci-second-regression). This case used to treat "non-zero"
# as RED, so on the CI host a checker that could not read its own snapshot was reported as
# `ALWAYS-RED — restored engine still reddens the checker` (exit 4) and the harness printed
#   `checkers that stayed red after restore: ["test-group-downgrade-check"]`
# — a statement about a snapshot read attributed to the checker's logic. Now:
#   RED steps   require EXACTLY 1 (a real violation); 3 ⇒ exit 5 `checker-not-evaluated: …`.
#   GREEN steps require EXACTLY 0;                   3 ⇒ exit 5 `checker-not-evaluated: …`.
#   Anything else (2 = usage/env, killed, …) is an infrastructure error (exit 2), never a verdict.
# The UNREADABLE phase CONSTRUCTS the premise instead of inheriting it from the host: it removes a
# loose object the baseline tree needs, so `git ls-tree -r` really fails and the checker must answer 3
# with a NAMED reason.
set -u
name="test-group-downgrade-check"
workdir="${1:?usage: $name.sh <workdir>}"
checker_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

baseline=""
fixture_dir=""
checker_out=""

# make_fixture — build a fresh temp repo (scripts/test.sh one-file glob + engine test at HEAD),
# record its baseline SHA. Subsequent checker runs use `$baseline`.
make_fixture() {
  fixture_dir="$(mktemp -d)"
  mkdir -p "${fixture_dir}/plugin/test" "${fixture_dir}/scripts"
  cd "${fixture_dir}"
  echo 'glob=(plugin/test/*.test.mjs)' > scripts/test.sh
  echo a > seed.txt
  git init -q
  git config user.email t@t
  git config user.name t
  git add seed.txt
  git commit -qm c1
  src engine > plugin/test/fixture.test.mjs
  git add plugin/test/fixture.test.mjs
  git commit -qm "add engine test"
  baseline="$(git rev-parse HEAD)"
}

src() { # $1 = group
  printf '// @test-group %s\nimport { test } from "node:test";\ntest("x", () => {});\n' "$1"
}

# run_checker <root> — run the checker, set `$checker_code` (its exit status) and `$checker_out`
# (stdout+stderr). Two GLOBALS on purpose: a `$(...)` wrapper would run in a subshell and lose them.
run_checker() {
  checker_out="$(node --no-warnings --experimental-strip-types "${checker_dir}/test-group-downgrade-check.ts" --root "$1" --baseline "${baseline}" 2>&1)"
  checker_code=$?
}

# expect_<state> <label> <root> — assert the checker's answer, exiting with THIS case's vocabulary:
# 3 = stayed-green, 4 = always-red, 5 = the checker was not-evaluated, 2 = infrastructure.
expect_green() {
  run_checker "$2"
  case "${checker_code}" in
    0) return 0 ;;
    3) echo "checker-not-evaluated: $1 — the checker could not read its snapshot (exit 3): $(printf '%s' "${checker_out}" | tr '\n' ' ' | head -c 400)" ; exit 5 ;;
    1) echo "ALWAYS-RED — $1 still reddens the checker: $(printf '%s' "${checker_out}" | tr '\n' ' ' | head -c 400)" >&2 ; exit 4 ;;
    *) echo "infrastructure — $1: the checker exited ${checker_code} (not a verdict): $(printf '%s' "${checker_out}" | tr '\n' ' ' | head -c 400)" >&2 ; exit 2 ;;
  esac
}

expect_red() {
  run_checker "$2"
  case "${checker_code}" in
    1) return 0 ;;
    0) echo "STAYED-GREEN — $1 did not redden the checker" >&2 ; exit 3 ;;
    3) echo "checker-not-evaluated: $1 — the checker could not read its snapshot (exit 3), so the RED half of this injection is UNPROVEN: $(printf '%s' "${checker_out}" | tr '\n' ' ' | head -c 400)" ; exit 5 ;;
    *) echo "infrastructure — $1: the checker exited ${checker_code} (not a verdict): $(printf '%s' "${checker_out}" | tr '\n' ' ' | head -c 400)" >&2 ; exit 2 ;;
  esac
}

# ── Phase 1: the uncommitted + committed-without-marker REDs and the GREEN restores ─────────────────
make_fixture

# GREEN baseline: no downgrade.
expect_green "the clean baseline" "${fixture_dir}"

# INJECT 1 (uncommitted): working-tree engine→serial → MUST go RED.
src serial > plugin/test/fixture.test.mjs
expect_red "an uncommitted engine→serial downgrade" "${fixture_dir}"

# RESTORE: back to engine (uncommitted) → back to GREEN.
src engine > plugin/test/fixture.test.mjs
expect_green "the restored engine" "${fixture_dir}"

# INJECT 2 (committed, no marker): commit the downgrade without the reason marker → MUST go RED.
src serial > plugin/test/fixture.test.mjs
git add plugin/test/fixture.test.mjs
git commit -qm "move to serial"
expect_red "a committed engine→serial downgrade without the marker" "${fixture_dir}"
rm -rf "${fixture_dir}"

# ── Phase 2 (fresh fixture): the sanctioned cases must be GREEN ──────────────────────────────────────
make_fixture

# LEGIT (committed, with marker): downgrade WITH the `@test-group-downgrade` marker → GREEN.
src serial > plugin/test/fixture.test.mjs
git add plugin/test/fixture.test.mjs
git commit -qm "test: @test-group-downgrade move flaky fixture to serial"
expect_green "a marked (sanctioned) downgrade" "${fixture_dir}"

# NEW-FILE: a file CREATED with a target group is not a downgrade → GREEN.
src serial > plugin/test/new-serial.test.mjs
git add plugin/test/new-serial.test.mjs
git commit -qm "add new serial test"
expect_green "a new file declared directly in a target group" "${fixture_dir}"
rm -rf "${fixture_dir}"

# ── Phase 3 (fresh fixture): the NOT-EVALUATED premise, CONSTRUCTED (the third value) ───────────────
# The premise is "a rev snapshot the checker needs cannot be READ". Removing the baseline commit's
# root TREE object from the fixture's object store makes `git ls-tree -r <baseline>` fail for real —
# no fixture seam, no injected decision inside the checker. The checker must answer 3 and NAME the
# failed read. This phase EXPECTS 3 (so it is a reading of the third value, not a verdict about the
# checker) and therefore does not by itself make the case `checker-not-evaluated`.
#
# ⛔ `QUAY_MUTATION_FORCE_CHECKER_NOT_EVALUATED=1` (set by `checker-mutation-check --meta-inject
# checker-not-evaluated`) reproduces the CI-host state on PURPOSE: the SAME unreadable snapshot is
# hit by a step that needs a VERDICT (the GREEN restore), so the case must exit 5 and the harness
# must file it under its own cell. Before the three-valued split this exact state printed
# `ALWAYS-RED` (exit 4) and surfaced as `checkers that stayed red after restore: [...]`.
make_fixture
root_tree="$(git -C "${fixture_dir}" rev-parse "${baseline}^{tree}")"
tree_obj="${fixture_dir}/.git/objects/${root_tree:0:2}/${root_tree:2}"
if [ ! -f "${tree_obj}" ]; then
  echo "infrastructure — the fixture's baseline tree object is not loose at ${tree_obj}; cannot construct the unreadable-snapshot arm" >&2
  exit 2
fi

if [ "${QUAY_MUTATION_FORCE_CHECKER_NOT_EVALUATED:-0}" = "1" ]; then
  rm -f "${tree_obj}"
  # A GREEN-expected step against an unreadable baseline ⇒ the checker answers 3 ⇒ exit 5 (named).
  expect_green "the clean baseline with an unreadable baseline tree" "${fixture_dir}"
  echo "infrastructure — the forced not-evaluated arm produced a verdict instead of exit 5" >&2
  exit 2
fi

rm -f "${tree_obj}"
run_checker "${fixture_dir}"
if [ "${checker_code}" != "3" ]; then
  echo "infrastructure — with its baseline tree object removed the checker answered ${checker_code}, expected 3 (NOT-EVALUATED): $(printf '%s' "${checker_out}" | tr '\n' ' ' | head -c 400)" >&2
  exit 2
fi
case "${checker_out}" in
  *"NOT-EVALUATED"*) ;;
  *) echo "infrastructure — the checker exited 3 without printing a NOT-EVALUATED reason: $(printf '%s' "${checker_out}" | tr '\n' ' ' | head -c 400)" >&2 ; exit 2 ;;
esac
# The third value is reachable AND named; the sanity phases above it all behaved.
rm -rf "${fixture_dir}"
exit 0
