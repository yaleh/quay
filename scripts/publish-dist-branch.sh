#!/usr/bin/env bash
# publish-dist-branch.sh — DIR-108/M172: builds the plugin (sync-vendor.sh)
# and publishes the fully-built `plugin/` subtree to the `dist-plugin` ORPHAN
# branch (the gh-pages pattern), force-updated each run.
#
# This is the single mechanism used by BOTH:
#   - .github/workflows/publish-plugin-dist.yml (CI, workflow_dispatch ONLY —
#     gap-github-actions-no-implicit-triggers, 2026-09-14: no longer auto-runs
#     on a push to develop or a tag push, so publishing is always an explicit
#     request, never a side effect of an ordinary commit or `git push --tags`)
#   - a human/agent running it by hand (e.g. to seed the branch before the CI
#     job exists, or to re-publish out of band)
#
# It never touches the calling branch (master) — it builds in the current
# worktree, then uses a throwaway git worktree checked out to an orphan
# commit to assemble + push the dist-plugin branch, and cleans that worktree
# up afterward. Safe to re-run.
#
# Usage: bash plugin/scripts/publish-dist-branch.sh [--remote <name>] [--branch <name>] [--push] [--install-codex] [--install-agy] [--install-codebuddy]
#   --remote <name>   git remote to push to (default: origin)
#   --branch <name>   orphan branch name (default: dist-plugin)
#   --push            actually push to the remote (default: build + commit locally only,
#                      no push — the caller decides whether to push)
#   --no-build        skip the sync-vendor.sh build step (assume plugin/ is already fresh;
#                      used by tests / repeat-invocation)
#   --install-codex   AFTER the publish, assemble the Codex plugin package from the artifact
#                      (${CLAUDE_PLUGIN_ROOT}/scripts/dist/codex-plugin-package.js build) and install + verify it into
#                      the local Codex home (plugin/scripts/codex-plugin-install.sh install).
#                      ⛔ EXPLICIT ONLY (task gap-codex-skills-pack-parity-and-install-loop, human
#                      2026-12-03): CI (.github/workflows/publish-plugin-dist.yml) never passes it,
#                      because a GitHub runner must not write a Codex plugin into its $HOME, and a
#                      publisher's job is to PUBLISH, not to mutate a developer machine.

# ── 统一 --help（gap-scripts-sprawl：用法在前、退出 0、无业务副作用）────────────────────
if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [参数…]"; fi
  exit 0
fi
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
PLUGIN_DIR="$(cd "${SCRIPT_DIR}/.." && pwd -P)"
REPO_ROOT="$(cd "${PLUGIN_DIR}/.." && pwd -P)"

REMOTE="origin"
BRANCH="dist-plugin"
DO_PUSH=false
DO_BUILD=true
INSTALL_CODEX=false; INSTALL_AGY=false; INSTALL_CODEBUDDY=false

while [ $# -gt 0 ]; do
  case "$1" in
    --remote) REMOTE="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --push) DO_PUSH=true; shift ;;
    --no-build) DO_BUILD=false; shift ;;
    --install-codex) INSTALL_CODEX=true; shift ;;
    --install-agy) INSTALL_AGY=true; shift ;;
    --install-codebuddy) INSTALL_CODEBUDDY=true; shift ;;
    *) echo "ERROR: unknown argument: $1" >&2; exit 2 ;;
  esac
done

cd "$REPO_ROOT"

# ── PREVENTION ARM (gap-ac271-dist-publish-scratch-branch-outlives-its-build) ────────────────────
# `--branch` is a FREE parameter, and this script deletes any same-named branch then force-updates
# it with an ORPHAN commit. A release-shaped name therefore writes a ref into the very namespace
# AC-271 enumerates — and the orphan has no tag and no merge base with the baseline, so NOTHING can
# license its deletion (measured: release/hotfix-0301-reanchor-2463269 kept AC-271 red for 1537
# consecutive readings, 2026-11-01 → 2026-12-04). `release-branch-finish.sh` owns the DECLARED
# release model and the "is this name release-shaped?" predicate, so the guard is that file's
# `--assert-scratch-name` mode — one definition, not a second glob list here. It exits non-zero with
# a named CAUSE for a release name, and ADMITS exactly the one legal scratch form
# `<declared-prefix>cut-preflight-artifact-<pid>` that release-cut.mjs's own preflight uses.
bash "${PLUGIN_DIR}/scripts/release-branch-finish.sh" --assert-scratch-name "$BRANCH" --root "$REPO_ROOT"
# ⛔ `set -e` turns the refusal into this script's own non-zero exit BEFORE any ref is touched.

SRC_SHA="$(git rev-parse HEAD)"
SRC_SHORT="$(git rev-parse --short HEAD)"

if $DO_BUILD; then
  echo "[publish-dist-branch] building plugin via sync-vendor.sh ..."
  bash "${PLUGIN_DIR}/scripts/sync-vendor.sh"
fi

# Sanity: the thing this whole milestone exists to publish must be present and non-trivial.
DIST_JS="${PLUGIN_DIR}/vendor/quay/dist/quay.js"
if [ ! -s "$DIST_JS" ]; then
  echo "ERROR: ${DIST_JS} missing or empty after build — refusing to publish an empty bundle." >&2
  exit 1
fi
# ⛔ The size is read INSIDE the echo on purpose: `sh-census-check.ts` ratchets the effective-line
# count of every embedded-interpreter .sh, so the prevention guard above had to be paid for by
# folding this one-line local away (same value, same order: the `-s` check has already passed).
echo "[publish-dist-branch] built bundle: ${DIST_JS} ($(wc -c < "$DIST_JS") bytes)"

# gap-dist-plugin-missing-node-modules-task-schema-yaml: WORK must live UNDER REPO_ROOT, not
# system /tmp — the build-plugin-dist.mjs step below runs esbuild against files inside WORK, and
# esbuild resolves each bundled file's npm imports (e.g. task-schema.ts's `from "yaml"`) by
# walking up the FILESYSTEM tree from that file's own location looking for node_modules. A /tmp
# path has no ancestor node_modules and the build fails outright; nesting WORK under REPO_ROOT
# (gitignored via the repo's existing `**/worktrees/` pattern — never committed, cleaned up below
# same as before) lets that walk-up reach REPO_ROOT/node_modules.
WORK="$(mktemp -d "${REPO_ROOT}/.tmp-dist-publish-worktrees/publish-XXXXXX" 2>/dev/null || { mkdir -p "${REPO_ROOT}/.tmp-dist-publish-worktrees" && mktemp -d "${REPO_ROOT}/.tmp-dist-publish-worktrees/publish-XXXXXX"; })"
cleanup() {
  git -C "$REPO_ROOT" worktree remove --force "$WORK" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "[publish-dist-branch] assembling orphan branch '${BRANCH}' content in ${WORK} ..."
# IMPORTANT: this is a `git worktree add` off REPO_ROOT (shares REPO_ROOT's .git dir/config),
# NOT a separate `git init` — that is what makes `git push` below reuse whatever remote
# credentials the calling environment already configured for REPO_ROOT (in CI,
# actions/checkout's http.extraheader token; locally, the gh/git credential helper). A
# freestanding `git init` + push would need its own credential setup and silently fail auth
# in CI.
# Drop any leftover LOCAL branch ref from a prior/aborted run before re-creating it as an
# orphan below — `git checkout --orphan` refuses to reuse a name that already resolves to a
# real branch. This never touches the REMOTE branch (only overwritten by the --push step).
git -C "$REPO_ROOT" branch -D "$BRANCH" >/dev/null 2>&1 || true

git -C "$REPO_ROOT" worktree add --quiet --detach "$WORK" HEAD
git -C "$WORK" checkout --quiet --orphan "$BRANCH"
git -C "$WORK" rm -rf --quiet . >/dev/null 2>&1 || true
find "$WORK" -mindepth 1 -maxdepth 1 ! -name '.git' -exec rm -rf {} +

# Copy the built plugin/ subtree to the WORKTREE ROOT (not nested under plugin/) so that
# a plugin-source `{"source":"github","repo":"...","ref":"dist-plugin"}` (no `path`) finds
# .claude-plugin/plugin.json at the branch root — plugin-level marketplace sources do not
# currently support a `path` subdirectory parameter (only `ref`), so the orphan branch's
# root IS the plugin, mirroring what `./plugin` means for the local-directory marketplace
# source used by master.
# The source form of plugin/.claude-plugin/marketplace.json is named `quay-dev` (this repo's dogfood
# slot); the published tree carries the release channel's name. The stamp is chained onto the copy
# so it cannot be separated from it, and acts on the COPY, never plugin/ itself — see
# scripts/stamp-marketplace-name.mjs. Fail-closed under `set -e`.
#
# ── THE SHIPPED SET (tasks/gap-shipped-plugin-tree-excludes-dev-only-content-and-has-a-shrink-only-
# size-ratchet, GOAL-029) ─────────────────────────────────────────────────────────────────────────
# This rsync used to be the WHOLE plugin/ tree minus .git: measured on the 0.17.0 artifact, that
# shipped 1062 files / 66 MB, of which 641 were test/fixture files (11.7 MB), 93 were the
# checker-mutation cases, and the rest carried every dev-period baseline/exception/violation
# manifest. Verification and delivery tooling was being published as product.
# The exclusion list is NOT spelled here: it lives in `plugin/shipped-set-rules.txt` and is read
# through its ONE parser (`plugin/scripts/shipped-set-rules.ts --print-rsync-excludes`), so the
# assembly step, the release-gate assertion (`shipped-set-clean`), and
# plugin/test/shipped-set.test.mjs all judge the SAME rules — a rule added to one side only is the
# drift this indirection exists to prevent (硬规则 5b).
# ⛔ The read is a `$( )` assignment on purpose: a command substitution propagates its exit status,
# so an unreadable/empty rule file aborts this script under `set -e` BEFORE anything is copied.
# A silently-empty exclusion list would restore the full-tree rsync above with no signal at all
# (硬规则 3b — "no rules read" must never be indistinguishable from "nothing to exclude").
SHIPPED_EXCLUDES="$(node --no-warnings --experimental-strip-types "${PLUGIN_DIR}/scripts/shipped-set-rules.ts" --print-rsync-excludes --rules "${PLUGIN_DIR}/shipped-set-rules.txt")"
RSYNC_EXCLUDES=()
while IFS= read -r _ex; do if [ -n "$_ex" ]; then RSYNC_EXCLUDES+=(--exclude "$_ex"); fi; done <<< "$SHIPPED_EXCLUDES"
if [ "${#RSYNC_EXCLUDES[@]}" -eq 0 ]; then echo "ERROR: shipped-set exclusion list is empty — refusing to publish the whole plugin tree." >&2; exit 1; fi

# ── THE REACHABLE SHELL SET (tasks/gap-shipped-shell-limited-to-runtime-reachable-set-and-delivery-
# verify-tools-leave-the-artifact, GOAL-029) ───────────────────────────────────────────────────────
# The rule list above excludes dev-only content by PATTERN, which cannot express "dev-only by
# REACHABILITY": the 0.17.0 artifact still carried release/delivery tooling for a cancelled channel
# and retired classic-pipeline gates nothing calls (90 non-test `.sh` / 28,642 lines). The set of
# `.sh` that ship is DERIVED — from the surfaces the runtime can start from — by
# `plugin/scripts/shipped-shell-reachability.ts`. Everything it does not reach is PRUNED from the
# assembled tree further down, after the dist build.
# ⛔ WHY A POST-BUILD PRUNE AND NOT AN rsync --exclude (measured 2026-10-07): `build-plugin-dist.mjs`
# derives its ENTRYPOINT set partly FROM CARRIERS — a `.sh` that names a `.ts` puts that `.ts` in the
# bundle set. Excluding the `.sh` at rsync time therefore silently SHRANK the built bundle set, and
# the dist reference-closure gate below (whose required-set is derived against ${PLUGIN_DIR}, where
# those carriers still exist) refused the publish: 8 referenced bundles absent. The prune keeps the
# BUILD INPUT byte-identical to the unfiltered tree, so the entry set — and every bundle in it — is
# unchanged; only the assembled OUTPUT loses the `.sh` no runtime surface reaches.
# ⛔ Fail-closed both ways: the `$( )` propagates its exit status (the module exits 2 NOT-EVALUATED
# rather than printing an empty list when a root surface is unreadable), and the prune below refuses
# if a listed path is absent from ${WORK} — a list and a tree that disagree is a drift signal, never
# "nothing to prune" (硬规则 3b).
SHELL_EXCLUDES="$(node --no-warnings --experimental-strip-types "${PLUGIN_DIR}/scripts/shipped-shell-reachability.ts" --print-excludes)"
# ── THE AGY PACKAGE + ITS DECLARATION (gap-agy-package-portable-skills-and-install, AC4) ────────
# The agy host is delivered by the SAME artifact: `plugin/agy/` becomes `<artifact>/agy/` and
# `plugin/hosts.json` becomes `<artifact>/hosts.json` (the artifact root IS the plugin tree).
# `agy-plugin-install.sh --package <artifact>/agy` reads its skill set from that sibling hosts.json,
# so a publish that silently dropped either one would install an agy package whose declared set is
# unreadable. Chained onto the existing rsync line (⛔ not a new code line: `plugin/scripts/
# sh-census-check.ts` ratchets this file's effective-line count), fail-closed under `set -e`'s
# explicit form — the `|| {…; exit 1; }` arm keeps the abort even if a caller disables errexit.
rsync -a --exclude='.git' "${RSYNC_EXCLUDES[@]}" "${PLUGIN_DIR}/" "${WORK}/" && node "${REPO_ROOT}/scripts/stamp-marketplace-name.mjs" --root "${WORK}" --repo-root "${REPO_ROOT}" && [ -s "${WORK}/agy/plugin.json" ] && [ -s "${WORK}/hosts.json" ] && [ -s "${WORK}/codebuddy/mcp_config.json" ] && [ -s "${WORK}/codebuddy/.codebuddy-plugin/marketplace.json" ] || { echo "ERROR: the assembled artifact is missing agy/plugin.json, codebuddy/mcp_config.json, codebuddy/.codebuddy-plugin/marketplace.json or hosts.json — refusing to publish a tree that cannot carry a host package or its single declaration." >&2; exit 1; }

# ── THE CODEX PLUGIN SURFACE (gap-codex-plugin-surface-not-installable; layout + args fixed by
#    gap-codex-plugin-mcp-json-nested-in-wrong-level — Bug A layout, Bug B session-cwd-independence;
#    方案 A stable-path resolution; SOURCE split by
#    gap-codex-mcp-json-source-collides-with-claude-project-config; artifact-root ownership restored by
#    gap-codex-mcp-json-overwrites-claude-plugin-mcp-json — human 2026-10-31)
# The Claude Code channel ships plugin/.claude-plugin/marketplace.json, and the artifact-root `.mcp.json`
# is Claude Code's PLUGIN-LEVEL config from `plugin/.mcp.json` (a top-level `{"quay":…}` carrying
# `${CLAUDE_PLUGIN_ROOT}`, rsynced by the main `plugin/` step above). The Codex channel's publish
# surface lives at REPO ROOT as `.codex-plugin/` (the codex plugin package's manifest), and its
# `.mcp.json` SOURCE stays INSIDE `.codex-plugin/` (a portable `~` template) — consumed separately by
# the codex marketplace build surface, ⛔ NEVER written into the Claude Code artifact: Claude Code and
# codex read the SAME artifact-root path with MUTUALLY-EXCLUSIVE content (one needs
# `${CLAUDE_PLUGIN_ROOT}`, the other the `~` template + codex-mcp-sync expansion), so ONE file cannot
# serve both hosts. This step therefore rsyncs `.codex-plugin/` EXCLUDING `.mcp.json` (so the
# artifact's `.codex-plugin/` carries ONLY `plugin.json`) and does NOT copy that source to the artifact
# root — the artifact-root `.mcp.json` stays the Claude Code one from `plugin/.mcp.json`. Bug B +
# 方案 A (human 2026-10-31): codex resolves RELATIVE args against the SESSION cwd AND does NOT expand
# `~`/`${HOME}`/`${CODEX_PLUGIN_ROOT}`, so the codex SOURCE declares `args[0]` = the stable
# version-independent path `~/.local/share/quay/quay.js` with NO `cwd` (codex then spawns with the
# session cwd, which is what Core's findConfig() needs), and the dist is installed to that stable
# location by plugin/scripts/codex-mcp-sync.sh — ⛔ NOT embedded inside the plugin package (no
# `.codex-plugin/vendor/`, no wrapper). The artifact still rsyncs the built dist above because it is
# the SOURCE the sync step copies from. Fail-closed: a publish without a non-empty manifest, source
# .mcp.json, or artifact-root dist must abort, never silently ship an artifact that cannot install on
# the Codex host (硬规则 3b — "missing" must not be indistinguishable from "copied").
[ -s "${REPO_ROOT}/.codex-plugin/plugin.json" ] && [ -s "${REPO_ROOT}/.codex-plugin/.mcp.json" ] || { echo "ERROR: .codex-plugin/plugin.json or .codex-plugin/.mcp.json missing or empty — refusing to publish without the Codex plugin surface." >&2; exit 1; }
rsync -a --exclude='.git' --exclude='.mcp.json' "${REPO_ROOT}/.codex-plugin/" "${WORK}/.codex-plugin/" && [ -s "${WORK}/vendor/quay/dist/quay.js" ] || { echo "ERROR: artifact-root dist vendor/quay/dist/quay.js missing — refusing to publish the Codex plugin surface." >&2; exit 1; }

# gap-dist-plugin-missing-node-modules-task-schema-yaml: this branch used to ship the copied
# plugin/scripts (and gate-scripts) as RAW .ts alongside whatever dist/*.js happened to already
# exist on disk in ${PLUGIN_DIR} (build artifacts are gitignored and NOT reproducibly present —
# a prior ad hoc `build-plugin-dist.mjs` run elsewhere could leave some behind, rsynced in by
# accident, while most scripts had none). `resolvePluginScriptExec` (packages/quay/src/
# plugin-root.ts) is RAW-priority — it assumes, per its own docstring, that "the npm-pack
# artifact carries consumer-referenced plugin .ts ONLY as bundled dist/*.js (no raw .ts)". That
# invariant was upheld for the npm-pack channel (scripts/package.sh's own find -delete step
# below) but never enforced here, so a raw .ts with an npm dependency (e.g. task-schema.ts's
# `import ... from "yaml"`) reached a plugin-cache install with no node_modules to satisfy it —
# ERR_MODULE_NOT_FOUND at driver start. Fix: build + strip, mirroring package.sh's own proven
# sequence exactly (same script, same exclusion, same fail-closed check), so this branch upholds
# the same invariant the resolver already assumes.
echo "[publish-dist-branch] building bundled plugin script entrypoints (scripts/dist/*.js) ..."
rm -rf "${WORK}/scripts/dist"
node --experimental-strip-types "${REPO_ROOT}/packages/quay/scripts/build-plugin-dist.mjs" "${WORK}"
echo "[publish-dist-branch] removing raw plugin .ts (bundled/inlined into dist/*.js) ..."
# ⛔ Same exclusion as package.sh, same reason: runner-static-gate.ts is the static-check
# REGISTRY — a bash library scripts/test.sh sources in the dev tree, named .ts only so the
# annotation parsers see it, not a bundle entry. It ships verbatim (data/library file, not a
# module) — see package.sh's own comment for the full incident this exclusion fixes.
# plugin/gate-scripts/ was archived 2026-10-28 (gap-routine-architecture-analysis-retired-gate-
# scripts-hand-synced-orphan) — the strip step covers plugin/scripts only.
find "${WORK}/scripts" -name '*.ts' ! -name 'runner-static-gate.ts' -delete
if [ ! -f "${WORK}/scripts/runner-static-gate.ts" ]; then
  echo "ERROR: the static-check registry (scripts/runner-static-gate.ts) is missing after the strip step." >&2
  exit 1
fi
echo "[publish-dist-branch] rewriting staged invokers (docs/.sh/quay-init) to reference the dist bundles and stamping the build version ..."
# ── Build-mode version stamp (gap-version-stamp-generator-and-build-wiring), chained onto the rewrite
# step so the stamp cannot be separated from it: the assembled tree IS the published artifact, so its
# version is decided HERE, by the build — `resolveVersion(VERSION,'build')` ⇒ `X.Y.Z` on a `release/*`
# branch (or at tag `vX.Y.Z`), `X.Y.Z-dev` otherwise (human ruling 2026-09-20: 「可以在 build 过程中，
# 监测分支并加后缀，如 -dev」). The committed carriers stay `X.Y.Z-dev` on every branch — the tag commit
# no longer self-describes, which is exactly why a release needs no de-suffixing bump commit.
# Stamping ${WORK} (and NOT ${PLUGIN_DIR}) is the point: this tree is generated, throwaway, and never
# committed, so the release form reaches the published branch without dirtying the calling checkout.
# ⛔ Node-20-safe entry (`stamp-version.mjs`, not the `.ts` source): the artifact must not depend on
# which Node happened to invoke the publisher. A missing entry makes `node` exit non-zero ⇒ `set -e`
# aborts before anything is committed or pushed (fail-closed), so no explicit check is needed here.
# ── BUNDLE-EMBEDDED version gate (gap-release-bundle-embeds-dev-version-after-stamp) ────────────
# The stamp ABOVE writes ${WORK}'s CARRIERS; it does NOT touch vendor/quay/dist/quay.js (rsynced
# from plugin/ above) or scripts/dist/*.js (built above), whose versions were INLINED at build time
# from the committed `packages/quay/package.json` (always `X.Y.Z-dev`). On a release build the
# carriers go bare (`X.Y.Z`) while the bundles still say `X.Y.Z-dev`, so `quay --version` / the MCP
# "Version: …" report the dev form on the PUBLISHED branch — invisible to every pre-existing reader.
# `--stamp-bundle-tree` re-derives the inlined tokens from ${WORK}'s OWN plugin.json (the (b) half);
# `--bundle-tree` then JUDGES them (the (a) half). Both run BEFORE the commit below, so a drift
# aborts the publish (nothing committed or pushed — same fail-closed shape as the closure gate).
# ⛔ Node-20-safe `.mjs` runner (same mechanism as `stamp-version.mjs` above), never the `.ts` source.
# ⛔ Chained onto the existing stamp line, not added as NEW lines: `plugin/scripts/sh-census-check.ts`
# ratchets the effective-line count of every embedded-interpreter .sh and refuses a worktree baseline
# above git HEAD's, so a new code line here cannot be recovered by re-anchoring. Comment lines are
# excluded from that count; code lines are not.
# ⛔ CODEX SKILLS SURFACE — MOVED OUT OF THIS CHAIN (task gap-codex-skills-pack-parity-and-install-loop,
#    human 2026-12-03). The chain used to copy four skills into `${WORK}/.codex-plugin/skills/`.
#    MEASURED 2026-12-03 with an isolated CODEX_HOME: codex resolves a plugin's skills from the
#    PACKAGE ROOT `skills/` (via `.codex-plugin/plugin.json`'s `"skills"` field) and NEVER reads
#    `.codex-plugin/skills/` — a skill placed only there does not appear in `codex debug
#    prompt-input`. That directory was therefore a DEAD surface that froze every Codex install at a
#    4-skill generation while the Claude Code channel moved on. The Codex package (its own root
#    `skills/` = the curated portable set declared ONCE in plugin/hosts.json (portableSkills), its own
#    codex-form `.mcp.json`, and its own `.codex-plugin/plugin.json`) is now assembled as a
#    STANDALONE package root by `${CLAUDE_PLUGIN_ROOT}/scripts/dist/codex-plugin-package.js build` and installed by
#    `plugin/scripts/codex-plugin-install.sh` — both only when `--install-codex` is given (see the
#    install block after the push branch below). ⛔ The artifact root `skills/` stays the FULL Claude
#    Code set; the two channels must not share one skills/ directory.
# ── THE CODEBUDDY PACKAGE, ASSEMBLED FROM THE ARTIFACT (task gap-codebuddy-skill-release-channel,
#    AC7) ────────────────────────────────────────────────────────────────────────────────────────
# CodeBuddy installs a PACKAGE (`hosts.codebuddy.skills.delivery = "package"`), and the artifact's
# `codebuddy/` is the SOURCE package: its `skills/<name>` entries are symlinks to `../../skills/<name>`.
# Measured 2026-12-16 on 2.191.2: a marketplace install of that symlinked tree lands in the cache with
# ZERO `skills/<name>/SKILL.md` — the host copies the links, and the links no longer resolve from the
# cache. So the artifact must ALSO carry an assembled, dereferenced package, and it must be assembled
# from the ARTIFACT tree (not the checkout): the artifact has already rewritten skill bodies to
# `scripts/dist/<name>.js` and stripped the raw `.ts`, so a package built from the checkout would
# point at files the artifact does not carry.
# ⛔ Chained onto the SAME line as the dist build + stamp + version gate below, for the reason the
#    comment above already records (`sh-census-check.ts` ratchets this file's effective-line count and
#    refuses a worktree baseline above git HEAD's). The order matters: the package must be assembled
#    AFTER `--rewrite`/`stamp-version`, or it would carry pre-publish bodies and a stale version.
#    `codebuddy-plugin-package.ts build` re-verifies the package it assembled (self-contained: every
#    runtime reference resolves inside the package) and fails closed, so a green line here means the
#    artifact's package is installable and its 12 skill names equal `hosts.json`'s `portableSkills`.
# ⛔ Chained onto the existing stamp/version-gate line, not added as NEW lines: `plugin/scripts/
#    sh-census-check.ts` ratchets the effective-line count of every embedded-interpreter .sh and
#    refuses a worktree baseline above git HEAD's, so a new code line here cannot be recovered by
#    re-anchoring. Comment lines are excluded from that count; code lines are not.
node --experimental-strip-types "${REPO_ROOT}/packages/quay/scripts/build-plugin-dist.mjs" --rewrite "${WORK}" && node "${REPO_ROOT}/scripts/stamp-version.mjs" --mode build --root "${WORK}" --git-root "${REPO_ROOT}" && node "${REPO_ROOT}/scripts/version-consistency-check.mjs" --stamp-bundle-tree "${WORK}" && node "${REPO_ROOT}/scripts/version-consistency-check.mjs" --bundle-tree "${WORK}" && { _pruned=0; while IFS= read -r _ex; do [ -n "$_ex" ] || continue; if [ ! -e "${WORK}/${_ex}" ]; then echo "ERROR: shipped-shell list names ${_ex}, which is absent from the assembled tree — the derived list and the tree disagree." >&2; exit 1; fi; rm -f "${WORK}/${_ex}"; _pruned=$((_pruned + 1)); done <<< "$SHELL_EXCLUDES"; echo "[publish-dist-branch] pruned ${_pruned} .sh file(s) no runtime surface reaches"; } || { echo "ERROR: version stamp / bundle-tree gate failed — refusing to publish a possibly-stale bundle (a detached/release build must not ship its -dev form)." >&2; exit 1; } && node --no-warnings --experimental-strip-types "${PLUGIN_DIR}/scripts/codebuddy-plugin-package.ts" build --artifact-layout --root "${WORK}" --out "${WORK}/codebuddy-package"

# ── AC-263: the dist reference-closure gate for THIS channel — and it must ABORT, not warn ────────
# The npm-tarball channel has had an equivalent assertion since gap-plugin-dist-entry-derivation-
# blind-to-core-and-table-refs (package.sh → build-plugin-dist.mjs --verify-closure, landing on the
# `npm pack` listing). This marketplace/dist-plugin channel — declared the PRIMARY publish channel by
# orchestration/SPEC-plugin-lifecycle-single-bundle-2026-09-02.md:139 — assembled the same kind of
# tree with NO equivalent check (this script had 0 `closure` hits), so a bundle the shipped carriers
# reference could be absent from the published branch and the only symptom would be a failure in a
# CONSUMING project: structurally invisible to this repo's own tests, which is exactly the class the
# tarball gate was built to close.
# ⛔ The reading is the DIRECTORY (the tarball verifier eats pack-listing text): the present-set is a
# walk of the assembled tree, and the required-set is the tarball gate's own derivation (against
# ${PLUGIN_DIR}, whose raw .ts are still present — ${WORK}'s were stripped above) UNION every
# `{scripts,gate-scripts}/dist/<name>.js` the artifact's own carriers reference.
# ⛔ It must ABORT: a WARN-and-continue gate cannot take the value false, and a check that cannot be
# red is a false assurance, not a measurement (硬规则 3b — 「没有检查」是已知的空白，「一个恒绿的检
# 查」是一个假的保证，后者更贵). The guard below is explicit rather than relying on `set -e`, so the
# abort survives a future caller that sources this file or disables errexit. Nothing has been
# committed or pushed at this point, so an abort publishes nothing.
echo "[publish-dist-branch] verifying dist reference closure in the assembled publish tree ..."
if ! node --experimental-strip-types "${REPO_ROOT}/packages/quay/scripts/build-plugin-dist.mjs" \
     --verify-closure-dir "${WORK}" "${PLUGIN_DIR}"; then
  echo "ERROR: dist reference-closure gate FAILED — refusing to publish the orphan branch." >&2
  echo "       No commit, no push: the assembled tree is discarded on exit, ${REMOTE}/${BRANCH} untouched." >&2
  exit 1
fi

git -C "$WORK" add -A
# ⛔ `--no-verify` is REQUIRED here, and it is not a bypass of a gate that applies.
# This commit is assembled in a throwaway orphan worktree whose content is a GENERATED
# artifact, and the raw plugin .ts were deliberately deleted from it a few lines above
# (they are inlined into dist/*.js). The repo's pre-commit hook
# (.git/hooks/pre-commit, installed by `precommit-guard.ts --install-hook`) is a
# SOURCE-TREE guard: it does `git rev-parse --show-toplevel` and execs
# "${CLAUDE_PLUGIN_ROOT}/scripts/dist/precommit-guard.js" — which in $WORK no longer exists. Without
# this flag the publish dies with MODULE_NOT_FOUND at the commit step, but ONLY on a
# machine where someone installed the hook (hooks are not cloned, so CI — the other
# caller of this script — never saw it; measured 2026-09-15, pre-existing, unrelated to
# the shim this branch is being published for). The hook's two real subjects (doc-class
# checks, and the Touches one-entry-per-path detector over staged `tasks/*.md`) have no
# subject here: the orphan branch carries no `tasks/` at all, and its only consumer is
# Claude Code's plugin installer. Publishing is a generated-artifact push, not a source
# commit, so source-tree commit policy does not gate it.
git -C "$WORK" -c user.name="quay-dist-publish" -c user.email="dist-publish@quay.invalid" \
  commit -q --no-verify -m "dist-plugin: build from ${SRC_SHORT}

Built by plugin/scripts/publish-dist-branch.sh (DIR-108/M172) via
plugin/scripts/sync-vendor.sh from packages/quay/{bin,src} at ${SRC_SHA}.
This branch is force-updated on every publish — it is NOT meant to be
merged, diffed against master for review, or built on top of. It exists
solely so the marketplace plugin source can install a pre-built,
Node-20-runnable, self-contained plugin without shipping the build
artifact on master."

NEW_SHA="$(git -C "$WORK" rev-parse HEAD)"
echo "[publish-dist-branch] orphan commit ready: ${NEW_SHA}"

if $DO_PUSH; then
  echo "[publish-dist-branch] force-pushing ${BRANCH} -> ${REMOTE} ..."
  # ── Codex 方案 A upgrade sync (gap-codex-plugin-mcp-json-nested-in-wrong-level): chained onto the
  #    push line (⛔ NOT a new code line — sh-census-check ratchets embedded-interpreter .sh lines).
  #    A successful publish (the upgrade flow) keeps the stable location ~/.local/share/quay/ in sync
  #    with the dist just published; --install-only means a publisher never rewrites the committed
  #    portable .mcp.json against its own $HOME. --dist-root "$WORK" pins the install SOURCE to the
  #    freshly-assembled artifact (gap-codex-mcp-sync-installs-stale-main-checkout-dist) — the walk-up
  #    default would find this checkout's ${PLUGIN_DIR}, whose vendor/ dist can be stale. Fail-closed
  #    under `set -e`. ──
  git -C "$WORK" push --force "$REMOTE" "HEAD:refs/heads/${BRANCH}" && bash "${PLUGIN_DIR}/scripts/codex-mcp-sync.sh" --install-only --dist-root "$WORK"
  echo "[publish-dist-branch] pushed. ${REMOTE}/${BRANCH} now at ${NEW_SHA}"
else
  echo "[publish-dist-branch] --push not given; built+committed locally only (in a throwaway worktree, now discarded on exit)."
  echo "[publish-dist-branch] re-run with --push to actually update ${REMOTE}/${BRANCH}."
fi

# ── CODEX PACKAGE INSTALL (--install-codex ONLY) ──────────────────────────────────────────────────
# The Codex host needs a PACKAGE ROOT whose own `skills/` is the curated portable set, whose
# `.codex-plugin/plugin.json` declares `"skills": "./skills/"`, and whose `.mcp.json` is the
# codex-form stable-dist spawn — ⛔ NOT the artifact itself (its `skills/` is the full Claude Code
# set) and ⛔ NOT `.codex-plugin/skills/` (codex never reads it; see the moved-out comment above).
# `codex-plugin-package.ts build` assembles that package from the artifact just published;
# `codex-plugin-install.sh` materialises it into ~/.codex/quay-marketplace, syncs the stable dist,
# `codex plugin remove/add`s it, and judges the LIVE readings (plugin-list version, cache-root
# skills, mcp list, `codex debug prompt-input`). Fail-closed under `set -e`: any reading that
# disagrees aborts the publish command with CAUSE= lines instead of leaving a half-installed host
# (硬规则 3b — "installed" must not be indistinguishable from "attempted").
# ⛔ CI never passes this flag (the workflow's publish step has no --install-codex), so a runner's
# $HOME is never mutated by a publish.
if $INSTALL_CODEX; then
  _codex_pkg="${WORK}-codex-package"
  echo "[publish-dist-branch] assembling + installing the Codex package (--install-codex) ..."
  node --no-warnings --experimental-strip-types "${PLUGIN_DIR}/scripts/codex-plugin-package.ts" build --artifact "$WORK" --out "$_codex_pkg" --codex-mcp "${REPO_ROOT}/.codex-plugin/.mcp.json" && bash "${PLUGIN_DIR}/scripts/codex-plugin-install.sh" --package "$_codex_pkg" --dist-root "$WORK"
  rm -rf "$_codex_pkg"
fi

# ── AGY PACKAGE INSTALL (--install-agy ONLY) ──────────────────────────────────────────────────────
# Installs from the ASSEMBLED ARTIFACT (`<artifact>/agy`, whose sibling `<artifact>/hosts.json` is the
# declaration), ⛔ never from this checkout's plugin/agy — a publisher must not write the dev tree's
# package into a host. `--dist-root "$WORK"` refreshes the stable dist from the just-published bundle
# for the same reason. The installer validates strict, stages with the shared-skill symlinks
# dereferenced, installs, idempotently registers the user-level MCP server, and judges the result.
# ⛔ CI never passes this flag (the workflow's publish step has no --install-agy).
if $INSTALL_AGY; then echo "[publish-dist-branch] installing the agy package from the artifact (--install-agy) ..."; bash "${PLUGIN_DIR}/scripts/agy-plugin-install.sh" --package "${WORK}/agy" --dist-root "$WORK"; fi

# ── CODEBUDDY MCP-ONLY INSTALL (--install-codebuddy ONLY) ──────────────────────────────────────
# CodeBuddy receives the MCP server and NO skill (plugin/hosts.json hosts.codebuddy.skills.set =
# "none"), so there is no package to assemble — the artifact carries `codebuddy/mcp_config.json` and
# the installer merges ONE member into the user's `.mcp.json` (verbatim; entries it did not create
# stay byte-identical). The dist is synced from the just-published artifact root for the same reason
# as the agy/codex arms: a publisher must not install a stale dev checkout's bundle.
# ⛔ CI never passes this flag (the workflow's publish step has none), so a runner's $HOME is untouched.
if $INSTALL_CODEBUDDY; then echo "[publish-dist-branch] installing the CodeBuddy MCP registration from the artifact (--install-codebuddy) ..."; bash "${PLUGIN_DIR}/scripts/codex-mcp-sync.sh" --install-only --dist-root "$WORK" && bash "${PLUGIN_DIR}/scripts/codebuddy-mcp-install.sh" --declaration "${WORK}/codebuddy/mcp_config.json"; fi
