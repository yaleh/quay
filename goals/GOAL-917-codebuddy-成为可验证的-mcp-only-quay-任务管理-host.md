---
id: GOAL-917
title: CodeBuddy 成为可验证的 MCP-only Quay 任务管理 host
status: achieved
kind: goal
origin: Human decision on 2026-12-10 selected the MCP-only CodeBuddy host
  profile; Claude Code alone uses drivers to execute tasks, while agy, Codex,
  and CodeBuddy use MCP for task management.
activatedAt: 2026-12-10T03:45:08.819Z
statusLog:
  - at: 2026-12-10T03:45:08.819Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-10T11:21:56.620Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 命题

CodeBuddy is an explicitly supported, interactive Quay task-management host through MCP only. Its support claim must be backed by reproducible Phase 0 measurements and a real nested-workspace MCP selfcheck, not by CLI help or a package file's existence.

## 范围

- Declare CodeBuddy as `interactive`, with no driver, task-execution, or cross-session capability.
- Use MCP for Quay task management. Do not ship CodeBuddy `execute`, `loop-driver`, or `drivers` skills.
- Measure the installed CLI version, effective MCP configuration scope, server argv/cwd, JSON-RPC initialize, and exposed tool count before locking the installer and host declaration.
- Keep tests and selfchecks isolated from the current user's persistent `~/.codebuddy` config; user installation is explicit and verifiable.
- AC-954 measures Phase 0; AC-955 verifies the resulting MCP-only host end to end.

## 非目标

- Do not add CodeBuddy as a driver or use it to implement quay tasks.
- Do not change Claude Code's exclusive responsibility for driver-based task execution.
- Do not treat an unreadable or unauthenticated CodeBuddy install as compatible.
- Do not modify the user's current CodeBuddy configuration as a side effect of testing.

## 退出条件

AC-954 and AC-955 are both achieved from their runnable criteria and real readings. The Phase 0 evidence must precede the final install/declaration design; the final selfcheck must exercise the CodeBuddy MCP client from a nested workspace and prove only the declared task-management support. Task status and merge state are not substitutes for these readings.