# AGENTS.md

Durable guidance for an AI agent (e.g. Codex, agy) operating in THIS project. Laid down by
`quay init`. Concise by design — the repeatable workflows live in the quay Skills, not here.

## What this project uses

This project's task store is `quay` (a provider-agnostic task board). Task state is
authoritative through the Provider ABI (`.quay/config.yml`); transcripts and session notes
are diagnostic context, never authoritative state.

## The quay MCP server (supplied at USER scope)

The quay MCP server is supplied ONCE at user scope by the installed quay host plugin. `quay init`
never re-declares it: a project-scoped `command`/`args` pair would pin a second definition that
drifts from the user-level install, and create-if-absent never converges (2026-12-07 decision).
When — and only when — no user-level quay MCP is detected, init lays a minimal
`.codex/config.toml` carrying just `cwd` (`"."`, project-root-relative): the only keys allowed
there are `cwd` and `default_tools_approval_mode` (`plugin/hosts.json`), and
`default_tools_approval_mode` is deliberately not written on this machine.

Tools: `task_list`, `task_get`, `task_check`, `task_write`. If the server is unavailable,
degrade explicitly to the quay CLI read path — never skip an authorization or a check because
the MCP server is down.

CodeBuddy reaches the SAME server MCP-ONLY: it receives the quay task-management tools and NO
skill (it is never an execution host), so register it once at user scope with
`bash plugin/scripts/codebuddy-mcp-install.sh` (idempotent; other MCP entries are untouched) and
judge it with `bash plugin/scripts/codebuddy-stage1-selfcheck.sh` (exit 3 = not evaluated).

## quay Skills (invoke explicitly)

- `$quay-task-operator` (Claude/Codex) or `/quay-task-operator` (agy) — bounded,
  human-authorized task read/check/create/edit transaction.
- `$quay-directive` (Claude/Codex) or `/quay-directive` (agy) — record a directive as a
  task-canonical `label:directive` task.

The skills are single-sourced in the quay plugin (`plugin/skills/`). `.agents/skills/` is the
agy workspace FALLBACK and is normally empty (agy resolves the installed plugin's skills);
`quay init --agents-skills` populates it with symlinks for a source-tree dev session. It
carries no copied policy.
