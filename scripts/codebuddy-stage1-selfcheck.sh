#!/usr/bin/env bash
# codebuddy-stage1-selfcheck.sh — is the CodeBuddy MCP-ONLY host actually live?
# (task gap-codebuddy-mcp-only-host-onboarding; declaration = plugin/hosts.json hosts.codebuddy,
#  logic = ${CLAUDE_PLUGIN_ROOT}/scripts/dist/codebuddy-stage1-selfcheck.js — this file only forwards.)
#
# It installs into an ISOLATED config dir, proves the installer is verbatim + idempotent, then runs
# a REAL `codebuddy mcp list` from a NESTED cwd and reads the CLIENT'S OWN initialize + tools/list
# through a transparent proxy (a `✓ Connected` is not a tool count — measured 2026-12-10).
#
# Usage: bash plugin/scripts/codebuddy-stage1-selfcheck.sh [--json] [--codebuddy <path>]
#          [--timeout <seconds>] [--no-live] [--require-phase0 <path>]
#        --require-phase0 CONSUMES docs/evidence/codebuddy-phase0-measurement.json as a REQUIRED
#        input: absent / unparsable / unmeasured ⇒ not-evaluated (exit 3), usable ⇒ cross-judged
#        against the live reading (a contradiction ⇒ exit 1).
# Exit: 0 = pass · 1 = fail · 3 = not evaluated (CLI absent / isolated dist cannot be installed)
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
exec node --no-warnings --experimental-strip-types "${SCRIPT_DIR}/dist/codebuddy-stage1-selfcheck.js" "$@"
