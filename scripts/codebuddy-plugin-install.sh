#!/usr/bin/env bash
# codebuddy-plugin-install.sh — install / verify quay's CodeBuddy package on the host.
# (task gap-codebuddy-skill-package-parity, AC4. Declaration: plugin/hosts.json hosts.codebuddy —
#  {set:"portable", delivery:"package", packageRoot:"skills"}; human ruling 2026-12-15, option C.)
#
# THIN ENTRY. The program — the package judgement (imported from codebuddy-plugin-package.ts), the
# install, and the install-tree / `plugin list` readings — lives in codebuddy-plugin-install.ts.
# This wrapper exists because the ENTRY POINT is a written-down interface (`plugin/hosts.json`
# hosts.codebuddy.userInstall.installer, AGENTS.md, the onboarding guide), and because a `.sh` that
# spells `node` itself is counted on the shell-census embedded-interpreter ratchet — delegating via
# gate_delegate_ts keeps that count at zero (the same shape as task-schema-check.sh).
#
# Modes (see the .ts header for the full contract):
#   install (default) · --verify (judge an EXISTING install) · --dry-run (print, write nothing)
# Three-valued: 0 = every reading passed · 1 = a reading disagrees · 2 = usage · 3 = not evaluated
#
# Usage: bash plugin/scripts/codebuddy-plugin-install.sh [--dry-run|--verify]
#          [--package <dir>] [--root <dir>] [--codebuddy <path>]
#          [--config-dir <dir>] [--home <dir>] [--timeout <seconds>] [--json] [--mcp]

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [参数…]"; fi
  exit 0
fi

source "$(dirname "$0")/gate-script-lib.sh"
gate_delegate_ts "dist/codebuddy-plugin-install.js" 0 "[--dry-run|--verify] [--package <dir>] [--root <dir>] [--codebuddy <path>] [--config-dir <dir>] [--home <dir>] [--timeout <s>] [--json] [--mcp]" "$@"
