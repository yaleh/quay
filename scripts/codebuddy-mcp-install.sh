#!/usr/bin/env bash
# codebuddy-mcp-install.sh — install/verify/uninstall quay's MCP server in a CodeBuddy user config.
# (task gap-codebuddy-mcp-only-host-onboarding; the DECLARATION is plugin/hosts.json
#  hosts.codebuddy, the LOGIC is ${CLAUDE_PLUGIN_ROOT}/scripts/dist/codebuddy-mcp-install.js — this file only forwards.)
#
# ⛔ MCP-ONLY host: this installer writes ONE member of `<config dir>/.mcp.json` and nothing else —
#    no skill, no package, no driver. The merge is verbatim: an entry this tool did not create is
#    left byte-identical (the CLI's own `mcp add-json` re-serializes the whole file — measured
#    2026-12-10 on CodeBuddy 2.190.0 — which is why the write is done by the TS sibling instead).
#
# Usage: bash plugin/scripts/codebuddy-mcp-install.sh [--json] [--config-dir <dir>] [--home <dir>]
#          [--dry-run] [--verify] [--uninstall] [--live] [--declaration <file>] [--codebuddy <path>]
# Exit: 0 installed/unchanged/verified · 1 a check failed · 3 not evaluated
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
exec node --no-warnings --experimental-strip-types "${SCRIPT_DIR}/dist/codebuddy-mcp-install.js" "$@"
