#!/usr/bin/env bash
# codebuddy-plugin-channel.sh — read / switch the enabled quay channel on this CodeBuddy host.
# (task gap-codebuddy-skill-release-channel, AC5. Declaration: plugin/hosts.json hosts.codebuddy —
#  {set:"portable", delivery:"package"}; human ruling 2026-12-15, option C.)
#
# THIN ENTRY. The program — the `codebuddy plugin list` row parse, the channel enumeration, and the
# enable/disable switch — lives in codebuddy-plugin-channel.ts. This wrapper exists because the
# ENTRY POINT is a written-down interface (the task's AC5, the onboarding guide), and because a `.sh`
# that spells `node` itself is counted on the shell-census embedded-interpreter ratchet — delegating
# via gate_delegate_ts keeps that count at zero (the same shape as codebuddy-plugin-install.sh).
#
# Modes (see the .ts header for the full contract):
#   --status · --dev [--package <dir>] · --release [--artifact <dir>]
# Five-valued reading: release | dev | ambiguous | none | not-evaluated
# Exit: 0 = an unambiguous channel (or a switch that took) · 1 = ambiguous / failed switch
#       2 = usage · 3 = not evaluated (no CLI, or the list could not be read)
#
# Usage: bash plugin/scripts/codebuddy-plugin-channel.sh --status
#          [--codebuddy <path>] [--config-dir <dir>] [--home <dir>] [--timeout <seconds>] [--json]

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [参数…]"; fi
  exit 0
fi

source "$(dirname "$0")/gate-script-lib.sh"
gate_delegate_ts "dist/codebuddy-plugin-channel.js" 1 "(--status | --dev [--package <dir>] | --release [--artifact <dir>]) [--codebuddy <path>] [--config-dir <dir>] [--home <dir>] [--timeout <s>] [--json]" "$@"
