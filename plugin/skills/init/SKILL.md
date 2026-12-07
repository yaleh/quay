---
name: init
description: "Initialize a workspace as a quay project — write the closed-set config surface (see 'Write surface') and print the explicit quay plugin install steps. Idempotent."
allowed-tools: Bash, Read
---

# init

## Host mapping

Portable skill (`plugin/hosts.json`); the Method is host-neutral — only harness spellings differ.

| Capability | Claude Code | Codex | agy |
|---|---|---|---|
| invoke | `/quay:init` | `$quay-init` (or follow this `SKILL.md`) | `/init` (or follow this `SKILL.md`) |
| subagent | `Agent` tool | `codex exec "<prompt>"` in a separate process, else serial in-session | none — serial in-session |
| cross-session | `ListAgents` → `SendMessage` | not available — in-session only | not available — in-session only |
| MCP | `mcp__plugin_quay_quay__init` (plugin auto-registers) | `init` on the user-level `quay` server | `init` on the user-level server (`agy mcp add …`) |
| plugin root | `${CLAUDE_PLUGIN_ROOT}` | package root (sibling of `.codex-plugin/`) | the agy plugins dir, or the stable dist `~/.local/share/quay/quay.js` |

Initialize the current workspace as a quay project. **init is a project initializer, NOT an
installer** (SPEC-plugin-lifecycle-single-bundle-2026-09-02 裁定 6): it writes ONLY the nine-item
closed set below — no `.claude/{skills,workflows,agents}` copies, no `plugin/scripts` copies, no
`orchestration/`/`docs/analysis/` copies, no `.quay/runtime` laydown. The quay extension files and
scripts are delivered by the **quay Claude Code plugin**, which this skill's output tells you how to
install explicitly.

**The entry point is ONE executable** — `${CLAUDE_PLUGIN_ROOT}/bin/quay init`. This skill delegates
to it rather than repeating the write logic inline; the whole engine is `packages/quay/src/init.ts`,
reachable IDENTICALLY as the Core CLI (`quay init`), the MCP `init` tool, and the npm/plugin
`bin/quay` entry. ⛔ A legacy shell entry still exists beside this skill for ONE release, as a
≤40-line shim that does nothing but exec `bin/quay init` (GOAL-029 / AC-332): it carries no write
logic and no `python3` invocation, so a quay project can be initialized with no Python on the
machine at all.

## Re-running on an existing project: RECONCILE, not "already exists"

Re-running `/quay:init` after a plugin upgrade is a first-class operation, and since
`gap-quay-init-native-reconcile` (2026-09-18) the version-level part of it is a **per-key reconcile**
instead of a skip: keys this version added to the `loop:` schema are filled from the single-source
default table (`LOOP_VERSION_DEFAULTS` in `packages/quay/src/init.ts`), values this version considers
incompatible are rewritten through a declared migration table, and every other key — and every
comment — is left byte-for-byte alone. A config that is already current is not rewritten at all.
This retires the failure mode that made the same fix necessary twice: a default added to the
fresh-install template but never to the upgrade path was unreachable for every project initialized
before it, no matter how many times init re-ran.

Three equivalent surfaces — CLI `quay init --root <dir>` (add `--json` for the machine-readable
report), and the MCP `init` tool with `{ "root": "<dir>" }` — all calling the same `runInit` and
returning the SAME JSON report.

⛔ `--reconcile` 与 `--force` 已移除 (GOAL-029 / AC-330, 人 2026-10-07). The target's STATE
decides everything, so neither flag selects anything a plain run would not already get; passing one is
now a hard error. Neither surface needs a READABLE config — that is the point. An ABSENT config is
written fresh; an EXISTING PARSEABLE one is upgraded in place (comment-preserving, validated before
the write); an UNPARSEABLE one is rebuilt from the defaults with the broken bytes preserved beside it
as `.quay/config.yml.corrupt-<timestamp>`. The real cause is always reported — never a name conflict
("already exists, use --force" was the old, and wrong, answer). The MCP `init` tool is registered
BEFORE any config is read, so it is reachable in precisely the workspace where every other tool is
not (see `packages/quay/src/mcp-server.ts`, the two-phase `startMcpServer`).

**The engine delivers the VERSION-LEVEL `loop:` defaults too**: on an EXISTING config
`ensureLoopConfig` first updates the four project-derived values
(`repo_root`/`test_command`/`tmux_session`/`worktree_root`), then `reconcile-config` fills every
ABSENT version-level default from `LOOP_VERSION_DEFAULTS` (`board`, `gates`, `fork_baseline`,
`doc_surfaces`) via the same `reconcileConfigContent` the CLI/MCP use. Already current ⇒ not
rewritten; `--dry-run` reports `would-reconcile: …`; unparseable ⇒ `NOT-EVALUATED`, untouched.
Before this step, re-running after an upgrade left `loop.board`/`loop.gates` absent and
`quay config validate` red
(gap-quay-init-sh-upgrade-leaves-version-level-loop-defaults-unfilled, measured 2026-10-07).

⛔ **There is no `serve:` version-default table any more** (AC-330). Every candidate value equalled
the resolver's own fallback (`SERVE_BINDING_FALLBACK` in `serve-binding.ts`), so writing the section
delivered nothing and made a fresh install and an upgrade disagree about whether it exists — the
fresh-install template used to emit `serve.host`/`serve.port` while the script's install did not.
Now neither writes it: an absent section IS the fallback. A user who pins their own `host:`/`port:`
keeps it verbatim (nothing writes under `serve:` on upgrade).

## Write surface (the nine-item closed set)

The closed set is the SINGLE source `CLOSED_SET_ITEMS` in
`packages/quay/src/init/delivery-surface.ts`; the list below is its SKILL-side rendering and must not
drift from it (`packages/quay/test/init-rerun-convergence.test.mjs` AC5 guards it — an item removed
here reds the suite).

```
.quay/config.yml              provider map + loop params (generated)
.quay/profiles.yml            launcher/model carrier (plugin template, verbatim)
tasks/                        task directory (created, empty)
goals/                        goal directory (created, empty)
.gitignore                    quay runtime-state ignore entries (appended, idempotent)
.claude/launch.settings.json  per-role launch config (plugin template, verbatim)
.claude/settings.json         enabledPlugins + permissions.allow (generated)
.agents/skills/               agy workspace FALLBACK (created; empty unless --agents-skills)
AGENTS.md                     host-facing resident guide (create-if-absent)
```

⛔ **No project-scoped `.codex/config.toml`.** The quay MCP server is supplied ONCE at USER scope by
the installed host plugin; an `init`-written project `[mcp_servers.quay]` table would be a second,
drifting definition create-if-absent can never converge (2026-12-07 decision) — that is why it is
not in the set, and why the generated `AGENTS.md` says the server is user-scoped.

Each item is CREATE-IF-ABSENT except `.quay/config.yml` (generated/reconciled) and
`.claude/settings.json` (read-modify-write); nothing pre-existing is overwritten. Re-running init on
an already-initialized project converges the host guide and the `.gitignore` runtime rules too
(`gap-quay-init-rerun-skips-delivery-surface-convergence`), so a surface added by a later version
reaches existing projects. `--agents-skills` is the explicit DEV SWITCH that fills `.agents/skills/`
with symlinks into `<plugin-root>/skills/`; the default leaves it empty because agy resolves the
installed plugin's skills, and a per-project symlink farm is a second skill-delivery path that can
drift. The retired extension-file copy machinery (`copy_one` / `copy_dir` / `derive_loop_scripts` /
`write_state_file` + the managed/conflict/stale three-state machine) was archived with
`gap-quay-init-closure-shrink-body` (AC168).

## ⚠️ Install the plugin first (config does NOT auto-install)

`enabledPlugins` only toggles an ALREADY-INSTALLED plugin, and an untrusted directory's project
settings are not read at all (SPEC §6 / T3) — so "config committed ⇒ auto-installed" is FALSE.
The printed steps are split into the THREE host sections (Claude Code / Codex / agy), and each
section DETECTS an existing user-level install before printing an install command (never register a
second definition):

**The authoritative renderer is `printInstallSteps()`** (`packages/quay/src/init/delivery-surface.ts`),
which `quay init` prints after every run. It opens with the **step-0 check** — does
`~/.claude/plugins/installed_plugins.json` already carry `quay@quay` at user scope? — so the three
scopes are never presented as equivalent choices when a user-scope record already exists. Run the
printed steps, accept the trust dialog, restart the session, then re-run `/quay:init` so this
version's version-level `loop:` defaults are filled.

**Read `references/host-install.md` when** you need what the printout deliberately does not carry:
the full scope table (and why a second `project`/`local` record PINS a version instead of enabling
anything), upgrade-in-place recipes with the measured Claude Code behaviour behind them, and the
retired `.quay/plugin` project link (`pluginLink.state`).

## Arguments

```
--root <dir>            workspace root (default: cwd)
--project <name>        project name (default: basename of --root)
--repo-root <path>      → .quay/config.yml loop.repo_root (default: --root)
--test-command <cmd>    → loop.test_command (detected via scripts/test.sh → package.json
                        scripts.test → go.mod → Cargo.toml when omitted; FAIL CLOSED on a miss)
--tmux-session <sess>   → loop.tmux_session (optional: detected best-effort by project name; null
                        when absent/ambiguous — never guessed, never a hard failure — the dual-tmux
                        model retired in SPEC-tmux-retirement-2026-09-03)
--worktree-root <dir>   → loop.worktree_root (default: sibling-of-repo; FAIL CLOSED on tmpfs)
--plugin-root <dir>     quay plugin dir (overrides ${CLAUDE_PLUGIN_ROOT} / self-resolution)
--force                 overwrite an existing .claude/settings.json
--dry-run               print what would happen, write nothing
--auto-commit-confirm   commit the laid-down files (non-interactive)
--auto-commit-skip      never commit
--agents-skills         DEV SWITCH: symlink <plugin-root>/skills/* into .agents/skills/ (default:
                        the directory is laid down EMPTY — agy resolves the plugin's skills)
```

`--all` / `--loop` / `--manager` / `--workflows` / `--agents` are accepted for backward
compatibility and now all converge to the same nine-item closed set (they no longer select copy
categories). `--check-drift` / `--check-dependency-closure` are retired (no copy surface to report).

## `loop.test_command` contract (what quay appends to your test entrypoint)

**Read this before writing `scripts/test.sh`.** quay's mechanical fan-in runs the project's suite
inside the task worktree. **Which command it runs is decided ONLY by the `loop:` declarations in
your `.quay/config.yml`** (see "The `loop:` fan-in contract keys" below) — `quay-init` writes
`suite_runner: delegated`, so a fresh project runs `bash -c "cd <worktree> && <loop.test_command>"`
and nothing in this section applies. If you additionally ship a bucket-protocol `scripts/test.sh`
and declare `suite_runner: quay-buckets`, quay invokes **that** script with its **own value-taking
flags appended**:

```
bash scripts/test.sh --buckets <task-id> --root <worktree> --state-dir <root>/.quay \
                     --runner inner --log-file <suite-log> --run-id <suite-run-id> \
                     --test-concurrency=<N>
```

The flag set above is the real one passed to quay's suite runner (`--buckets` / `--root` /
`--state-dir` / `--runner` / `--log-file` / `--run-id`), plus `--test-concurrency=<N>` which the
runner splices into the command it hands to `test.sh`. Under `suite_runner: delegated` (the
`quay-init` default) the full suite is `bash -c "cd <worktree> && <loop.test_command>"` —
`loop.test_command` itself never receives these flags.

⚠️ **Your tolerance obligations.** A violation is not harmless — it burns whole worker sessions
(quay-fleet, 2026-09-13: three consecutive fan-in rounds with byte-identical logs, caused by the
first item below). The drop-in `case` head is in `references/loop-fan-in-keys.md`; the three
obligations are:

1. **Consume a value-taking flag together with its value.** Shifting only the flag leaves the value
   behind, where your positional handling reads it as a test file name (`--buckets <task-id>`
   produced `Could not find '<task-id>'`).
2. **Never treat a flag's value as a positional test-file argument.** Anything you do not recognize
   as a flag must not be consumed as a path.
3. **A positional path that does not exist is an ERROR, not a skip.** Skipping it empties your file
   list and makes a criterion naming a missing file pass unconditionally — a green that cannot go
   red is not a measurement.

⚠️ **The decision is a DECLARATION, never a file's existence** (GOAL-027 / AC-316): quay used to
treat "this project has a `scripts/test.sh`" as "this project is quay-shaped" and then called that
script with quay's own flags. A third-party project that correctly named its own entrypoint
`scripts/test.sh` (the name `--test-command` detection suggests) therefore had quay's flags handed
to a script that never agreed to consume them, and every mismatch surfaced as "read nothing"
rather than as an error. Shipping a file no longer changes quay's behaviour; declaring the
capability does.

### The REQUIRED `loop:` keys — `board` and `gates`

Two `loop:` keys are not optional, and a fresh install writes both:

| key | fresh-install value | meaning |
|---|---|---|
| `board` | `native` | The provider the loop driver scans. `readLoopParams()` hands it to the driver as the MCP `task_list`/`task_write` `provider` argument, so it must name a provider the config's own `providers:` map enables. |
| `gates` | `["acceptance"]` | The gate(s) the driver runs on each task (the MCP `gate_run` `gate` argument). `acceptance` is a **built-in** gate (`gate/registry.ts`), so it resolves on a fresh project whose own `gates:` section is still the commented-out scaffold. |

Both are **required**: `quay config validate` (and the MCP `config_validate` tool — the same
`validateConfig`) reports an error when either is missing, and `readLoopParams` FAIL-CLOSES, so a
config without them both fails validation and leaves the driver unable to run. A declared-but-empty
or ill-typed `gates` is still an error — the requirement is on the key's PRESENCE and TYPE, and this
is deliberate rather than lax.

These are **version-level defaults**, so they live in one table — `LOOP_VERSION_DEFAULTS` in
`packages/quay/src/init.ts` — which the fresh-install template emits and the upgrade fill reads.
There is now ONE writer (the TS engine) reading that table directly, so a default can no longer be
added to the fresh install and forgotten by the upgrade path: the two arms share the table.

### The `loop:` fan-in contract keys

Three OPTIONAL keys decide how fan-in runs your suite — `suite_runner`, `scoped_command`,
`doc_check_command`. ⛔ **None is written by init**: the engine's version-level table carries only
the keys the validator REQUIRES (`board`, `gates`) plus `doc_surfaces` and the fork baseline. A
project declares the ones it actually has; an absent key is the honest reading
(`no-scoped-command-declared` / `no-doc-check-command-declared`, with `suite_runner` falling back
to `delegated` iff `loop.test_command` is declared), while a declared-but-malformed value FAILS
CLOSED rather than being silently treated as "not provided".

**Read `references/loop-fan-in-keys.md` when** you are writing or debugging the project's
`scripts/test.sh`, its scoped entrypoint, or its doc-check entrypoint — it carries the per-key
value table, the three tolerance obligations, the drop-in flag-consumption head, and what violating
them costs (a burned worker session per round; the driver stops after one unattributable suite-red
and reaches `needs-human` earlier still on byte-identical logs).

## The scoped gate's output contract (`SCOPED-THIN`) — read this before writing a scoped entrypoint

quay's mechanical fan-in has a **scoped gate**: before the full suite it runs the project's scoped
entrypoint (`.quay/config.yml` `loop.scoped_command`; a project that declares none is recorded as
`not-evaluated` — quay does not invent a scoped run for you) so that a per-task regression is
caught in seconds instead of after a full suite.

**The contract (one line, and it is the whole point of this section):** when the scoped
entrypoint resolves **no test files to evaluate** for the task (= nothing was measured), it MUST
print one line on stdout

```
SCOPED-THIN selected=0
```

and still exit **0**. The marker is matched **at the start of a line** (after trimming) — a
sentence that merely *mentions* `SCOPED-THIN` somewhere in its middle is not a match.

**Why this is required, not a nicety.** Exit-code-only signalling cannot tell "I ran your tests
and they passed" apart from "I ran nothing": both exit 0. quay records the two as *different
values* — `green` vs `not-evaluated` — and the only witness to "nothing was measured" is the
entrypoint itself. Without the marker, a scoped gate that measured nothing is recorded as a pass,
which is a green that can never go red. Two real consequences you will otherwise hit:

- Tasks whose deliverable is shell/script/config files list no test files in `## Touches`, so a
  "select the test files named in Touches" entrypoint selects **zero** and, without the marker,
  silently reports success on every round.
- A human reading a `scoped-gate: ok` record cannot tell whether the gate worked at all.

**Adopt it like this:**

1. **Touches names test files ⇒ the scoped run MUST really run them.** If your selector finds the
   files the task declares but runs none of them, that is a defect in your selector, not something
   to report as success. Do **not** print the marker in this case.
2. **Touches names no test files ⇒ run the check you do have** (your own linter/contract checker/
   build) and print the marker only if that check measured nothing either. A project-delivered
   checker that genuinely ran is a real scoped run: exit 0 with no marker, and it will be recorded
   `green`.
3. **Never print the marker to make a red run green.** A non-zero exit is recorded `red`
   regardless of the marker; the marker is only read when the command exited 0.

**What quay records** (`.quay/fan-in-step-trace.jsonl`, one `scoped-gate` `step-end` record per
fan-in; `ok` is the control-flow field, `verdict` is the value):

| scoped run | `verdict` | `reason` |
|---|---|---|
| ran ≥1 test file, all green | `green` | — |
| ran ≥1 test file, some red | `red` | the failure summary (and the step fails the fan-in) |
| exit 0 + `SCOPED-THIN …` | `not-evaluated` | `scoped-thin(selected=0)` |
| no scoped command declared | `not-evaluated` | `no-scoped-command-declared` |

`not-evaluated` does **not** fail the fan-in (the full suite still runs, and it is the only thing
that actually measured the change) — it is there so that "nothing was measured" is never written
down as a pass.

## `loop.doc_surfaces` — what quay is allowed to skip the full suite for

Before running the full suite, quay's mechanical fan-in classifies the task branch's delta
(`git diff --name-only <fork> HEAD`) as **doc** (the scoped + doc phases already verified it ⇒ the
full suite is skipped) or **code** (the full suite must re-run). Which paths count as doc is decided
in three states, never a bare yes/no:

| state | when | doc = |
|---|---|---|
| `registry` | the tree carries quay's own checker registry (`runner-static-gate.ts`, under the plugin's `scripts/` directory) | the paths no change/full-tier checker's `@static-object` glob matches, among quay's own surfaces |
| `declared` | no registry, and `.quay/config.yml` declares `loop.doc_surfaces` | those path prefixes, plus `tasks/` |
| `conservative-default` | neither | only `tasks/`, `goals/`, `.quay/` — the surfaces quay itself writes |

**Why you should declare it.** `quay-init` writes the conservative default so that a project is
never left without a judgment, but that default names only quay's own directories: in **your**
project a delta under `docs/`, `website/`, `notes/` — or whatever your documentation and telemetry
live in — counts as **code**, and every such task pays a full suite. Add them:

```yaml
loop:
  doc_surfaces: ["tasks/", "goals/", ".quay/", "docs/", "website/docs/"]
```

Rules of the declaration:

1. **A listed entry is a path PREFIX, matched segment-wise** — `docs` covers `docs/a/b.md` but not
   `docs-old/a.md`. A trailing slash, a leading `./` and a doubled slash are all normalised away, so
   write it the way your tree reads.
2. **Anything not listed is CODE** (fail-closed): an unrecognized path may break a suite quay cannot
   see, so it is never assumed harmless. Declaring a path quay has no checker for costs a suite run;
   failing to declare a path a checker reads loses a verification. Only one of those is recoverable.
3. **`tasks/` is always doc**, declared or not — it is the fan-in's own task file, already covered by
   the scoped and doc phases.
4. **The declaration is yours.** `quay-init` writes it only when the key is absent; a value you set
   is preserved verbatim by every upgrade.
5. **It only applies where there is no registry.** A tree carrying quay's checker registry (i.e.
   quay itself) is judged by that registry — so **do not commit a copy of that registry into your
   project** to make classification "work": it does not fix the judgment, it makes quay's checker
   list decide your project's doc/code split.

Run the judgment yourself, on any set of paths:

```bash
node --experimental-strip-types <plugin-root>/scripts/select-static-checks-for-touches.ts \
     --classify-delta --root . docs/a.md server/x.ts
```

It prints the CODE paths (one per line, empty = the whole delta is doc) and always exits 0 for
well-formed input — no registry required.

## Steps

### 1. Resolve the plugin root

`quay init` resolves the plugin root in this order: `--plugin-root <dir>` (highest precedence),
then `${CLAUDE_PLUGIN_ROOT}`, then self-resolution from the entry point's own path
(`<plugin-root>/bin/quay`). It verifies `<plugin-root>/.claude-plugin/plugin.json` exists and fails
closed otherwise.

### 2. Run the initializer

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/quay" init \
  --root "$(pwd)" \
  --plugin-root "${CLAUDE_PLUGIN_ROOT}" \
  [--test-command <cmd> --project <name> --repo-root <path> --tmux-session <sess>]
```

### 3. Follow the printed install steps

The script prints `claude plugin marketplace add` + `claude plugin install` (or the npm-global
`register-plugin.mjs` path). Run them, accept the trust dialog, restart — then the `.claude/settings.json`
`enabledPlugins` block takes effect.

### 4. Next step: start the drivers

After the nine-item laydown, the workspace is READY for the drivers skill (`/quay:drivers`): one
idempotent in-session call that starts the promotion + worker drivers and the web server. This is
step ④ of the current enablement flow — **① install ② start a Claude Code session ③ `/quay:init`
④ `/quay:drivers` ⑤ `/quay:manager`** (`SPEC-tmux-retirement-2026-09-03.md` §1.4/Layer 3b).

## Reference docs (SPEC declaration point)

Every on-disk `SPEC-*.md` under `orchestration/` must be declared at each declaration point
(`spec-declaration-point-check` derives the points by grepping `plugin/skills/**`).

**Read `references/spec-declaration.md` when** you add, rename or retire a SPEC document — it
carries this repo's declaration list and the checker's contract.
