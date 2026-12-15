# AGENTS.md

Durable guidance for an AI agent (e.g. Codex) operating in THIS repository. This is the
Codex-facing authority surface; it and the `.claude` surface resolve to ONE canonical
contract under `plugin/skills/` (single-source, enforced by
`scripts/agents-claude-drift-check.ts`). Concise by design — the repeatable workflows
live in the repository Skills, not here.

## What this repo is

`quay` is a provider-agnostic task board: a small Core CLI/MCP client plus a pluggable
Provider ABI. **The task store reached through the Provider ABI is the authoritative
state.** A task is `{id, title, status, role, labels, parent/children, body}`; `body`
markdown carries `## Proposal / ## Plan / ## Acceptance Criteria / ## Definition of Done`.
Directives are TASK-CANONICAL (`label:directive` tasks — no `directives/*.md` file).
Transcript/session evidence is diagnostic context, NEVER authoritative state.

## Supported commands (MCP-first, CLI-fallback)

The quay MCP server is supplied by the USER-LEVEL host plugin (`codex mcp list` shows the
`quay` row); a consumer project needs no project-scoped `.codex/config.toml`. This repo's own
tracked `.codex/config.toml` is DOGFOOD: it pins the dev workspace to the vendored build
(`plugin/vendor/quay/dist/quay.js`). Tools: `task_list`, `task_get`, `task_check`,
`task_write`. If Quay MCP is unavailable, degrade EXPLICITLY and use the CLI fallback for the
read path:

```
node packages/quay/bin/quay.ts task list --label directive --json
node packages/quay/bin/quay.ts task view <id> --json
node packages/quay/bin/quay.ts task check <id> --json
```

Missing MCP is degraded-but-working, never a reason to skip authorization or checks.

## Repository Skills (invoke explicitly)

- `$quay-task-operator` → canonical `plugin/skills/quay-task-operator/SKILL.md`: the
  bounded, human-authorized task read/check/create/edit transaction.
- `$quay-directive` → canonical `plugin/skills/quay-directive/SKILL.md`: record a
  directive as a task-canonical `label:directive` task.

`.agents/skills/*` are symlinks into `plugin/skills/` — they carry NO copied lifecycle
policy. Host invocation syntax (`$` vs `/`) is the only per-host difference.

## Google Antigravity CLI (`agy`) — Stage 1 surface (measured, not assumed)

`agy` reads the SAME shared skills, through the SAME `.agents/skills/` symlinks — invoke
`/quay-task-operator` (slash, not `$`). Discovery is resolved from the WORKSPACE root (the
enclosing git root), so a session launched in a nested directory still sees it.

MCP is the one place where agy differs from Codex, and the difference was MEASURED on
agy 1.5.22/1.5.23 rather than inferred:

- agy honors NO project-scoped MCP config. `.agents/mcp_config.json` and `.mcp.json` are
  ignored; only `~/.gemini/config/mcp_config.json` (user) and an enabled plugin's
  `mcp_config.json` are read.
- a PLUGIN-scoped server is spawned with the installed plugin directory as cwd, a USER-level
  server with the session cwd. Quay's server finds its workspace from cwd, so the
  workspace-aware registration is the USER-level one:
  `agy mcp add quay node ~/.local/share/quay/quay.js mcp` (the stable dist is installed by
  `bash plugin/scripts/codex-mcp-sync.sh --install-only`).
- `plugin/agy/` is the installable package (manifest + MCP declaration + a symlink to the
  canonical operator skill). Its own MCP declaration serves the bootstrap tools only; it is
  how the skill ships, not the recommended runtime path.

Verify with the two probes and the self-check — each is three-valued and fails closed:

```
node --experimental-strip-types plugin/scripts/agy-compat-probe.ts --json
node --experimental-strip-types plugin/scripts/agy-mcp-path-probe.ts --project . --cwd packages/quay/src --json
bash plugin/scripts/agy-stage1-selfcheck.sh
```

## agy dev channel: the 2026-12-10 measurement (and the switch it justifies)

Codex dogfoods the vendored build through a project-scoped `.codex/config.toml`; agy honors NO
project-scoped MCP config, so its spawn source is always the USER-level registry. The measurement
(**agy 1.5.27, 2026-12-10**, real binary, throwaway then real `HOME`) is in
`tasks/gap-agy-dev-dogfood-mcp-channel.md` — summary:

- two user-level SERVERS (`quay`, `quay-dev`): BOTH spawn, each caches all 29 tool schemas, and calls
  go through ONE `call_mcp_tool {ServerName, …}` dispatcher ⇒ no shadowing. Safe, but pointless.
- two PLUGIN packages carrying the same 12 skill names: `available_commands` carries **`drivers`
  TWICE** — same-named skills DUPLICATE without a namespace ⇒ unsafe; no second package was landed.
- `disabled: true` does NOT stop a server from being spawned: a DISABLED `quay` row still produced
  `mcp/quay/` = 29 schemas after a session start (plugin also disabled — same result), and only
  REMOVING the row gave 0. The row, not the flag, is the switch.
- **quota**: every model turn returned 429 (`Individual quota reached`), so "the model called
  quay-dev" stays **not-evaluated** — every reading above is session init / the tool cache.

**Verdict: co-existing PLUGINS are unsafe; co-existing SERVERS are safe but pointless** ⇒ the dev
channel is a **SINGLE SWITCH**, `plugin/scripts/agy-mcp-sync.sh`:

```
bash plugin/scripts/agy-mcp-sync.sh --status    # release | dev | both | none | unreadable
bash plugin/scripts/agy-mcp-sync.sh --dev       # snapshot, upsert quay-dev, REMOVE the quay row
bash plugin/scripts/agy-mcp-sync.sh --release   # restore the snapshot byte-for-byte (sha256)
```

Exactly one quay server is CONFIGURED at a time. `--dev` removes the release row (never hand-writes
its command/args); `--release` restores the pre-dev file byte-for-byte, sha256-verified, then deletes
the snapshot; a second `--dev` keeps the ORIGINAL restore point; a registry that lost this script's
own `quay-dev` row is REFUSED rather than overwritten (an operator edit is not the tool's to discard);
an absent dev build or unreadable CLI is `NOT-EVALUATED`. The vendored build is gitignored — build first.

Real-host reading (2026-12-10): `agy mcp list` went `quay enabled` → `quay-dev enabled` (no `quay`
row; `mcp/quay/`=0, `mcp/quay-dev/`=29) → `quay enabled`, `mcp_config.json` sha256 unchanged.
`host-doctor --host agy` reads the channel (`agy.devWorkspaceMcpSource`):
in the dev workspace release OR dev are both readings (neither red), only "both enabled at once" is
red, and a consumer project still expects release. Skill delivery stays `agy-plugin-install.sh`'s job.

## CodeBuddy — package-delivery host (measured, not assumed)

⚠️ **2026-12-15 (human ruling, option C): CodeBuddy is no longer MCP-only.** It is `interactive` +
`{set:"portable", delivery:"package"}` and receives **all 12 portable skills** — including
`execute` / `loop-driver` / `drivers` — after Phase 1 measured six delivery arms as passed in
isolated roots (`docs/evidence/codebuddy-skill-delivery-measurement.json`: M1–M6 all `passed`,
`assertMeasured.ok=true`, `notEvaluated=[]`). It still has **no driver primitive and no cross-session
delivery**: the skills run their serial fallbacks and label a same-session audit as such.

Two readings that must not be confused with delivery, both measured:
`codebuddy plugin validate` exits 0/`valid:true` even when the manifest names an absent skill
directory (M1), and `codebuddy plugin install <dir>` printed a failure and **still exited 0**
(re-measured 2026-12-16). Delivery is judged by the INSTALL TREE plus the host's own `plugin list`.

The contract is `plugin/hosts.json`; the measured procedure is the host onboarding guide.
Install/verify the package: `bash plugin/scripts/codebuddy-plugin-install.sh [--verify|--dry-run]`
(package build/verify: `node --experimental-strip-types plugin/scripts/codebuddy-plugin-package.ts`);
MCP only: `bash plugin/scripts/codebuddy-mcp-install.sh [--verify|--uninstall]`; the combined real
reading (0/1/3): `bash plugin/scripts/codebuddy-stage1-selfcheck.sh`.

## The write discipline (every mutation)

read + capability check → EXPLICIT human authorization → before-snapshot + semantic diff
→ `expectedStatus` CAS where applicable → immediate freshness re-read → MCP write →
MCP readback → task-schema check (`node plugin/scripts/task-schema-check.ts <file>`,
exit 0) → independent CLI readback → scoped Git diff + commit (ONLY the authorized task
artifact). A CAS conflict or an unrelated dirty-file overlap with the intended commit
path FAILS CLOSED. `expectedStatus` is NOT atomic same-status body CAS — do not claim it
is; if that guarantee is needed, file a separate provider-neutral product task.

## Build/test boundary

A complete build runs only as a real build step that produces artifacts. Never run build
verification inside fan-in, CI, or any automated test process (nested builds included);
tests consume the prebuilt `dist` and fail closed when it is absent.

## Concurrent-work protection

Commit only the authorized paths (never `git add -A`). Leave unrelated pre-existing
worktree changes untouched. One writer to canonical state at a time; if this workspace's
autonomous loop may run, do not race it on `master` (pause via its sentinel or use a
private worktree).

## Prohibited autonomous actions

This repository grants agents NO autonomous lifecycle authority. Every item below holds
in every session; a human-authorized conversation may lift one item for one action only.

<!-- PROHIBITED-AUTONOMOUS-ACTIONS: canonical list, mirrored verbatim from plugin/skills/quay-task-operator/SKILL.md; scripts/agents-claude-drift-check.ts asserts these two blocks stay set-identical. -->
- no independent AC/DoD ticking
- no task close or completion
- no SELECT or execute milestone
- no worker launch
- no merge, ABSORB, or schedule continuation
- no treating transcript/session evidence as authoritative state
<!-- /PROHIBITED-AUTONOMOUS-ACTIONS -->
