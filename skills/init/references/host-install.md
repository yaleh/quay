# Host install, upgrade and retirement

> **Scope: Claude Code only.** This file carries the Claude Code plugin install/upgrade procedure.
> The other supported hosts (Codex, `agy`) and what each one receives are declared once in
> [`plugin/hosts.json`](../../../../plugin/hosts.json); the measured procedure for adding a fourth
> host is
> [`docs/references/host-onboarding-new-coding-agent.md`](../../../../docs/references/host-onboarding-new-coding-agent.md).
> ⛔ Install commands are **not** copied here or anywhere else in the docs: their single source is
> `printInstallSteps()` (`packages/quay/src/init/delivery-surface.ts`) plus each host's own
> self-check (`plugin/scripts/<host>-stage1-selfcheck.sh`).

**When to read this:** the init skill's own body carries only the summary. Read this file when you
need what `printInstallSteps()` (the authoritative renderer, `packages/quay/src/init/delivery-surface.ts`)
does not carry in its printout: the full scope table and why a second `project`/`local` record PINS a
version, the measured upgrade-in-place recipes, and the retired `.quay/plugin` project link.

## ⚠️ Install the plugin first (config does NOT auto-install)

`enabledPlugins` only toggles an ALREADY-INSTALLED plugin, and an untrusted directory's project
settings are not read at all (SPEC §6 / T3) — so "config committed ⇒ auto-installed" is FALSE. The
script's output carries the explicit steps. **Step 0 is a check, not an install** — the printer
reads `~/.claude/plugins/installed_plugins.json` first, so the three scopes are never presented as
equivalent choices when a user-scope record already exists:

```bash
# 0. FIRST: is quay@quay already installed at user scope? (the script's printout does this for you)
claude plugin list --json | jq -r '.[] | select(.id=="quay@quay") | .scope' | sort -u
#    → "user" listed ⇒ ALREADY INSTALLED. Do NOT install again, and do NOT add a project/local
#      record "to enable this project": such a record PINS a version and does NOT follow the
#      user-scope upgrades. Upgrade the user record in place instead (see below).
claude plugin marketplace add yaleh/quay                                # only when nothing is installed
claude plugin install quay@quay --scope user                            # ...at the scope YOU choose
# (or the npm-global path: npm install -g quay — its register-plugin.mjs postinstall registers the
#  marketplace source only; pass QUAY_PLUGIN_SCOPE=user|project|local to enable it in the same run)
```

**Why the check is step 0** (gap-init-install-steps-must-detect-existing-user-scope-install): init
does not run the install — it prints steps and an agent runs them. Presenting `user|project|local`
as equivalents made an agent add a project-scope record on top of an existing user-scope install;
the project record pinned its own version and stopped following user upgrades (measured 2026-10-21:
user 0.19.0 present, project record pinned 0.20.0). ⇒ **`--scope project` / `--scope local` are
deliberate overrides, not a default recommendation**: each one PINS a version for that project. The
default printout (no explicit scope request) does not carry the project/local command at all; when
a caller explicitly requests that scope, the command appears **together with** the pin warning. A
record whose scope is `project`/`local` is never needed merely to *enable* a project that a
user-scope install already covers.

⚠️ **`marketplace add` takes ONE `<source>`, not `<name> <source>`.** The two-argument form is
rejected outright (Claude Code 2.1.280: `✘ Invalid marketplace source format. Try: owner/repo,
https://..., or ./path`). The registered name is **not** aliasable either — it is the `name` field
of the source root's `.claude-plugin/marketplace.json`. And registering a *directory* here would be
wrong twice over: it pins the project to a path on one machine, and a directory source loads the
plugin **in place** with no install record — `claude mcp list` looks Connected while nothing was
ever installed. The published channel is the github source above; this repo's own dog-food channel
is the separate name `quay-dev` (directory → `<this repo>/plugin`, declared at user scope, SPEC §4b).

⚠️ **When nothing is installed yet, choose `--scope` deliberately — but the value is the consumer's.**
`claude plugin install` defaults to `scope=user`, so it is always worth passing `--scope`
explicitly; which value is right depends on how you want to run quay (human ruling 2026-10-06,
SPEC §4b revision). **If a user-scope record already exists, the choice is already made** — see the
step-0 check above: a second project/local record does not "enable" anything the user record does
not already enable; it only pins a version that stops following user-scope upgrades.

| `--scope` | what it means | where the enable is written |
|---|---|---|
| `user` | ONE version for every project on this machine — upgrade once, here | `~/.claude/settings.json` |
| `project` | a per-project on/off switch, version pinned for that project | `<cwd>/.claude/settings.json` |
| `local` | this working copy only, not committed | `<cwd>/.claude/settings.local.json` |

⚠️ **Only the DEV channel is scope-restricted.** The published channel `quay@quay` may be enabled at
**any** of the three scopes. What the user level must not carry is the **dev** channel — the
`quay@quay-dev` key, the directory source `<this repo>/plugin`, and quay paths in `env` — because
that injects this repository's working tree into every project on the machine (STANDING goal AC-161 /
SPEC §4b). `--scope user` for `quay@quay` is a legal, deliberate choice, **not** an AC-161 violation.

### Upgrading: update IN PLACE, at the scope the record already holds

⛔ Never uninstall-then-reinstall at a different scope: for a consumer who installed at `user` scope
that recipe *removes their install* and replaces it with a project-scoped one. `claude plugin update`
upgrades in place, and guessing the wrong scope fails closed instead of moving the record:

```bash
# (1) which scope ACTUALLY holds the record? (never assume `project`)
claude plugin list --json | jq -r '.[] | select(.id=="quay@quay") | .scope' | sort -u
# (2) update IN PLACE, at that scope
claude plugin update quay@quay --scope <the scope just printed>
# (3) re-run /quay:init in the project: it fills the version-level `loop:` defaults this version added
#     (`.quay/plugin` is NOT created any more — see "The project link is RETIRED" below)
```

Measured 2026-10-06 / Claude Code 2.1.290 in a throwaway `CLAUDE_CONFIG_DIR`, at both scopes:

- version unchanged ⇒ `✔ quay is already at the latest version (0.15.0).`, exit 0, and
  `installed_plugins.json` is byte-identical — safe to run speculatively;
- version changed (0.15.0 → 0.99.0) ⇒ `✔ Plugin "quay" updated from 0.15.0 to 0.99.0 for scope
  user. Restart to apply changes.`, exit 0; the entry keeps its `scope` and its `installedAt`, and
  only `installPath` / `version` / `lastUpdated` move. Nothing is written to another scope's
  settings file;
- wrong scope ⇒ exit 1, `✘ Failed to update plugin "quay@quay": Plugin "quay" is not installed at
  scope user` — the record is not moved.

(Re-filling a *damaged* cache payload is a different problem, and `update` does not solve it:
measured 2026-09-15 / Claude Code 2.1.271 against a cache entry whose payload was empty, `update` and
a re-`install` both short-circuit on the unchanged version — 0 → 0 files.
Remove-the-record-then-install re-materialized it, 0 → 1.)

Then accept the trust dialog the first time you enter the directory, and restart the session.

### The project link `.quay/plugin` — RETIRED (2026-10-25)

⛔ `/quay:init` **no longer creates** `<project>/.quay/plugin`. The link existed to point a consumer
that runs **without Core in the loop** (e.g. a server that `execFile`s quay with `cwd` = the project
root) at "the plugin root the last init ran from". That made it a **second version resolver** beside
the session layer's plugin-scope rule, and the two necessarily diverge (measured 2026-10-06: the link
sat at 0.14.0 while every session loaded 0.15.0). Nothing in Core ever read it
(`plugin-root.ts` resolves from its own install location), so removing it moves no binding.

What init does now — reported as `pluginLink.state` in the `--json` report:

| on disk at `<project>/.quay/plugin` | what init does | `pluginLink.state` |
|---|---|---|
| a symlink (left by an older init) | deletes it | `retired` |
| nothing | nothing | `absent` |
| a regular file or directory | **refuses**, leaves it byte-identical | `refused` |
| `--dry-run` + a symlink | reports, writes nothing | `would-retire` |

An external process that must locate the quay CLI resolves it from the **Claude Code plugin scope
records** (`installed_plugins.json`: `scope` / `installPath` / `version`), not from the project
directory. The single canonical contract for that — including what to do when the record is missing or
points at a deleted directory — is `docs/references/external-consumer-cli-location.md`. ⛔ Do not write
a second copy of the resolution rules in this file.

To get a path instead of reading the record yourself, run the reference implementation:

```sh
node --experimental-strip-types "${CLAUDE_PLUGIN_ROOT}/scripts/dist/resolve-quay-cli.js" --project "$PWD" --field cli
```

(exit 0 = resolved · 2 = absent · 3 = record unreadable; ⛔ it never falls back to `quay` on PATH).
