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

Codex dogfoods the vendored build through a project-scoped `.codex/config.toml`. agy cannot:
it honors NO project-scoped MCP config, so the spawn source is always the USER-level registry.
Whether a second, dev channel could simply be ADDED was measured on **agy 1.5.27, 2026-12-10**,
against a throwaway `HOME` (real binary, real `agy` verbs — not a fixture):

| what was put in the temp HOME | what the nested session actually saw |
|---|---|
| two user-level MCP servers (`quay` → stable dist, `quay-dev` → vendored build) | BOTH spawn and enumerate; `~/.gemini/antigravity-cli/mcp/quay/` and `…/quay-dev/` each hold all 29 tool schemas. Tool calls go through ONE dispatcher, `call_mcp_tool {ServerName, ToolName, Arguments}` (also visible in a real 2026-12-07 transcript), so identical tool names in two servers cannot shadow each other. |
| two plugin packages (`quay` 0.35.0-dev, `quay-dev` 0.35.0-dev) each carrying the same 12 skill names, `quay-dev`'s `drivers` description marked | the session's `available_commands` carries **`drivers` TWICE** — one release body, one marker body. Same-named skills from two plugins do NOT shadow and do NOT namespace; they DUPLICATE into two same-name slash commands. Byte-identical copies collapse, differing bodies do not. |
| release plugin DISABLED, dev plugin ENABLED | exactly one `drivers`, and it is the dev body — agy's plugin enable/disable is itself a clean single switch |
| **quota** on this host | every model turn returns 429 (`Individual quota reached`, 0 % weekly remaining until 2026-12-13). The readings above were taken WITHOUT a model turn: session init (`agy -p … --output-format stream-json` emits `init` before the turn) and the per-server tool cache are produced at session setup. A claim that "the model actually called quay-dev" is therefore **not-evaluated** here, not "dev works". |
| pre-existing quirk, release-only host | `quay-directive` and `quay-task-operator` already appear TWICE with one installed plugin (same on the real `HOME`) — agy's dedupe is content-based, not name-based, and is independent of this channel. |

A second round was run on the REAL `HOME` (same agy, same day), because the temp-HOME run cannot see the
installed plugin's own server. Deleting the per-server caches and starting a session shows which rows
actually spawn:

| registration state | `mcp/quay/` after a session start | `mcp/quay-dev/` |
|---|---|---|
| dev: `quay` DISABLED, `quay-dev` enabled | **29 schemas — still spawned** | 29 |
| dev, release PLUGIN disabled + `quay` row DISABLED | **29 — still spawned** (so it is the disabled row, not the plugin) | 29 |
| dev, `quay` row REMOVED | **0** | 29 |
| release: `quay` enabled, no `quay-dev` row | 29 | 0 |

**⇒ on agy 1.5.27 `disabled: true` does NOT stop a server from being spawned and enumerated.** Removing
the row is the only state in which the two do not co-exist, so the switch removes it and relies on the
snapshot for losslessness.

**Verdict: two co-existing PLUGINS are unsafe (duplicate same-name commands); two co-existing
SERVERS are safe but pointless.** So the dev channel is a **SINGLE SWITCH**, landed as
`plugin/scripts/agy-mcp-sync.sh`:

```
bash plugin/scripts/agy-mcp-sync.sh --status    # release | dev | both | none | unreadable
bash plugin/scripts/agy-mcp-sync.sh --dev       # snapshot, upsert quay-dev, REMOVE the quay row
bash plugin/scripts/agy-mcp-sync.sh --release   # restore the snapshot byte-for-byte (sha256)
```

Exactly one quay server is CONFIGURED at a time. `--dev` removes the release row (never hand-writes
its command/args) and `--release` puts the pre-dev file back byte-for-byte, verified by sha256 and
then deletes the snapshot; a second `--dev` keeps the ORIGINAL restore point; a registry that no
longer carries this script's own `quay-dev` row is REFUSED rather than overwritten (an operator edit
is not the tool's to discard); an absent dev build or an unreadable CLI is `NOT-EVALUATED`. The
vendored build is gitignored — build it first (or pass `--dist <quay.js>`).

Real-host readings taken 2026-12-10 (`--dev` → `--release`, byte-identical restore):
`agy mcp list` went `quay enabled` → `quay-dev enabled` (no `quay` row) → `quay enabled` again, and
`~/.gemini/config/mcp_config.json` was `6a790766…5a6d` before and after. A model turn could not be
run (quota), so "the model called quay-dev" stays not-evaluated; what IS demonstrated is that agy
spawns the dev server and enumerates its 29 tools from the session cwd while the release server is
absent.

`host-doctor --host agy` reads the channel (`agy.devWorkspaceMcpSource`): in the dev workspace the
live channel is a READING (release or dev — neither is a red), and only "both enabled at once" is a
red. A consumer project still expects the release channel. The plugin side is deliberately NOT
included in the switch: skill delivery stays `agy-plugin-install.sh`'s job, and the measurement
above (not the design intent) is what ruled a second package out.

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
