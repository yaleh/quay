#!/usr/bin/env bash
# prebuilt-dist-preflight.sh — THE prebuilt-dist precondition for scripts/test.sh
# (gap-worktree-prebuild-dist-contract).
#
# WHY THIS FILE EXISTS. `8b1cb76f4` removed the in-suite build: scripts/test.sh used to build its
# own dist bundles, and afterwards only checked that four files EXISTED, while
# packages/quay/test/helpers/cli-entry.mjs fell back to `bin/quay.ts` when the bundle was missing
# or stale. A fan-in/worktree suite not preceded by a real build therefore silently ran on the
# .ts source entry — `server-status-web-control-same-pid.test.mjs` AC4
# (`QUAY_CLI.endsWith(".js")`) red, three fan-ins blocked. The contract this file mechanises:
#
#   * the test entry NEVER builds (CI and the mechanical fan-in build BEFORE it — see
#     plugin/scripts/worker-fan-in.ts `ensurePrebuiltDist`),
#   * a bundle that is missing or stale is a NAMED PRECONDITION (exit 3), never a test failure
#     (exit 1 would read as "a test went red"),
#   * "missing" and "stale" are DIFFERENT facts and MUST NOT share a reading (硬规则 3b: a
#     judgment whose vocabulary has no separate state cannot tell "checked and passed" from
#     "never checked").
#
# TOKENS (one vocabulary, two writers — the fan-in trace's `prebuiltSource` field uses the same
# values, so CI and fan-in cannot describe the same tree two different ways):
#   PREBUILT_DIST_MISSING   exit 3 — at least one of the four bundles does not exist.
#   PREBUILT_DIST_STALE     exit 3 — every bundle exists, but at least one is OLDER than a `.ts`
#                                    source it is built from.
#   exit 2                         — the caller did not supply a root (environment error, ⛔ not
#                                    a precondition verdict).
#   QUAY_PREBUILT_DIST_SOURCE (env) — how the consumed bundle was produced:
#                                    `ci-build-step` | `fresh-build` | `tree-cache` | `unknown`.
#
# FRESHNESS IS THE SAME PREDICATE cli-entry.mjs APPLIES — `bundle mtime >= newest src/bin .ts
# mtime`. `find -newer` is STRICTLY newer, so "no source is newer than the bundle" is exactly
# cli-entry's `distMtime >= srcNewest`; the preflight and the resolver can never disagree about
# which trees are acceptable. The sibling test (plugin/test/prebuilt-dist-preflight.test.mjs)
# pins that agreement rather than trusting this comment.
#
# ⛔ SOURCED, never executed. scripts/test.sh sources this file and calls
# `require_prebuilt_dist`; there is no `set -e` here and no top-level side effect, so sourcing it
# is free.

# The four bundles the suite consumes. `<root>` is the tree under test — scripts/test.sh passes
# its own `repo_root`; a hermetic fixture passes a temp tree.
prebuilt_dist_bundles() {
  local root="$1"
  printf '%s\n' \
    "${root}/packages/quay/dist/quay.js" \
    "${root}/packages/quay-native/dist/quay-native.js" \
    "${root}/plugin/vendor/quay/dist/quay.js" \
    "${root}/plugin/vendor/quay-native/dist/quay-native.js"
}

# The `.ts` sources those bundles are built from — the SAME set cli-entry.mjs's
# newestSourceMtime() scans (`src/` and `bin/` of both packages).
prebuilt_dist_source_dirs() {
  local root="$1"
  printf '%s\n' \
    "${root}/packages/quay/src" \
    "${root}/packages/quay/bin" \
    "${root}/packages/quay-native/src" \
    "${root}/packages/quay-native/bin"
}

# Echo the first `.ts` source newer than <bundle>, or nothing when the bundle is fresh.
# `find -newer` is STRICTLY newer ⇒ an equal mtime is FRESH, the same `>=` boundary
# cli-entry.mjs uses.
prebuilt_dist_first_newer_source() {
  local root="$1" bundle="$2" dir hit
  while IFS= read -r dir; do
    [ -d "${dir}" ] || continue
    hit="$(find "${dir}" -type f -name '*.ts' -newer "${bundle}" -print -quit 2>/dev/null)" || hit=""
    if [ -n "${hit}" ]; then
      printf '%s\n' "${hit}"
      return 0
    fi
  done < <(prebuilt_dist_source_dirs "${root}")
  return 0
}

# require_prebuilt_dist — fail closed (exit 3) unless every dist bundle exists AND is at least as
# new as the .ts source it is built from. On success prints one provenance line naming
# QUAY_PREBUILT_DIST_SOURCE, so a CI/fan-in log states WHICH build produced the bundle under test.
require_prebuilt_dist() {
  local root="${PREBUILT_DIST_ROOT:-${repo_root:-}}"
  if [ -z "${root}" ]; then
    echo "scripts/test.sh: prebuilt-dist preflight: no repo root (repo_root/PREBUILT_DIST_ROOT unset)" >&2
    exit 2
  fi

  local -a bundles=()
  local bundle
  while IFS= read -r bundle; do
    [ -n "${bundle}" ] && bundles+=("${bundle}")
  done < <(prebuilt_dist_bundles "${root}")

  local -a missing=()
  for bundle in "${bundles[@]}"; do
    [ -f "${bundle}" ] || missing+=("${bundle}")
  done
  if [ "${#missing[@]}" -ne 0 ]; then
    echo "scripts/test.sh: PREBUILT_DIST_MISSING: the test entry does not build; build before running tests:" >&2
    printf '  - %s\n' "${missing[@]}" >&2
    echo "scripts/test.sh: run: node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist" >&2
    exit 3
  fi

  local -a stale=()
  local newer
  for bundle in "${bundles[@]}"; do
    newer="$(prebuilt_dist_first_newer_source "${root}" "${bundle}")"
    if [ -n "${newer}" ]; then
      stale+=("${bundle} (newer source: ${newer})")
    fi
  done
  if [ "${#stale[@]}" -ne 0 ]; then
    echo "scripts/test.sh: PREBUILT_DIST_STALE: a dist bundle is older than the .ts source it is built from; rebuild:" >&2
    printf '  - %s\n' "${stale[@]}" >&2
    echo "scripts/test.sh: run: node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist" >&2
    exit 3
  fi

  echo "scripts/test.sh: prebuilt-dist source=${QUAY_PREBUILT_DIST_SOURCE:-unknown} fresh" >&2
}
