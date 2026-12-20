#!/usr/bin/env bash
# codex-plugin-install.sh — the ENTRY FORM for installing a built Codex plugin package into a Codex
# home and verifying the live install (tasks/gap-codex-skills-pack-parity-and-install-loop).
#
# The mechanism lives in `codex-plugin-package.ts` (subcommand `install`): materialise the package
# into `<CODEX_HOME>/quay-marketplace/plugins/quay`, register the local marketplace, sync the stable
# dist (`~/.local/share/quay/`), `codex plugin remove` + `codex plugin add`, then judge FOUR live
# readings — the `codex plugin list` version, the installed cache-root `skills/` set, `codex mcp
# list`, and the `quay:*` names `codex debug prompt-input` actually renders. Any disagreement exits
# non-zero with the reading that failed.
#
# Thin by design (the same shape as release-cut.sh): a bash entry point, ONE TypeScript logic file.
# ⛔ This used to be impossible: there was no script at all — the ~/.codex/quay-marketplace package
# was hand-assembled (mtime 2026-11-01) and could not be reproduced from the repo.
#
# Usage: bash plugin/scripts/codex-plugin-install.sh --package <dir> --dist-root <dir> [more]
#        (all other flags are passed through to `codex-plugin-package.ts install`; see --help)
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
exec node --no-warnings --experimental-strip-types "${SCRIPT_DIR}/dist/codex-plugin-package.js" install "$@"
