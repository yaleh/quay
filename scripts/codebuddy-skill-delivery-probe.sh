#!/usr/bin/env bash
# codebuddy-skill-delivery-probe.sh — does CodeBuddy actually DELIVER the execution-surface skills
# into a session? (task gap-codebuddy-skill-delivery-measurement; the LOGIC is
# ${CLAUDE_PLUGIN_ROOT}/scripts/dist/codebuddy-skill-delivery-probe.js — this file only forwards.)
#
# Six arms, each a real reading in a per-arm isolated HOME/CODEBUDDY_CONFIG_DIR: M1 manifest
# validation (plus the "does validate check the directories exist?" control), M2 the install tree
# (12/12 SKILL.md + idempotency), M3 the client's OWN <available_skills> block, M4 the description
# budget / body hard-cap reading, M5 same-name conflict across two marketplaces, M6 MCP coexistence.
# ⛔ It edits no host declaration: it produces readings, and the evidence file is written by the
# probe itself (`--evidence`), never hand-edited.
#
# Usage: bash plugin/scripts/codebuddy-skill-delivery-probe.sh [--json] [--workspace <dir>]
#          [--codebuddy <path>] [--timeout <seconds>] [--no-model-endpoint] [--assert-measured]
#          [--keep-isolated] [--evidence <path>]
# Exit: 0 all six arms passed · 1 an arm failed · 3 an arm could not be evaluated (CAUSE= is named)
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
exec node --no-warnings --experimental-strip-types "${SCRIPT_DIR}/dist/codebuddy-skill-delivery-probe.js" "$@"
