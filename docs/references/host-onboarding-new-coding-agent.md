# Host onboarding: adding a new coding agent to quay

> **What this document is.** A *procedure* for adding a fourth host to quay. It is **not** a
> declaration and **not** a judgment: the declaration is `plugin/hosts.json`, the machine-side
> judgment is `plugin/scripts/host-doctor.ts`, and the repo-side judgment is
> `plugin/scripts/host-parity-check.ts`. If a sentence here conflicts with one of those files,
> the file wins and this guide is the bug.
>
> **Audience.** A maintainer (human or agent) adding support for a coding-agent CLI that is not
> Claude Code, Codex, agy, or CodeBuddy. The work is *host integration*, not product architecture:
> quay Core and the Provider ABI stay host-agnostic.
>
> **Measured, not assumed.** Every host-specific claim below carries a date and a version. The
> four current hosts are declared in `plugin/hosts.json`; read that file first. The current reading
> (2026-12-15) is: Claude Code `driver+interactive` / 15 skills / plugin delivery; Codex
> `interactive` / 12 portable skills / package delivery; agy `interactive` / 12 portable skills /
> package delivery with a user-level MCP registration; CodeBuddy `interactive` / 12 portable skills
> / package delivery + user-level MCP registration. ⚠️ CodeBuddy read **0 skills (MCP-only)** until
> 2026-12-15 — see §Roles for what changed and the measurement that justified it.

---

## 0. What "supported" means

A host is supported only when **four** surfaces exist and are judged:

| Surface | Question it answers | Where it lives | How it is judged |
|---|---|---|---|
| **Declared** | What does this host receive, and how? | `plugin/hosts.json` | `host-parity-check` (`hosts.allDeclared`) |
| **Packaged** | Does the package actually carry the declared skills, MCP declaration, and runtime files? | `plugin/<host>/` (package hosts) or `plugin/` (plugin hosts); an MCP-only host carries `plugin/<host>/mcp_config.json` and nothing else | `host-parity-check` package arms + package builder/installer |
| **Installable** | Can a user install it reproducibly, and does the installed state match? | `plugin/scripts/<host>-plugin-install.sh` (+ optional package builder) | installer `--verify`, `<host>-stage1-selfcheck.sh`, `host-doctor` |
| **Judged** | Can each claim be false, and is "could not measure" a distinct value? | doctor/parity checks + tests | exit `0/1/3`, positive and negative arms |

A skill file appearing in a directory is **none** of these. "The skill exists" and "the host
discovers and executes the skill" are different claims; do not collapse them into one verdict.

### Roles

`hosts.<id>.role` is a capability claim, not a label:

- `driver+interactive` — the host can run quay's autonomous loop (subagent dispatch, cross-session
  delivery, host scheduling). Only Claude Code has this today.
- `interactive` — a human-authorized operator session can invoke skills and reach MCP; no
  autonomous lifecycle authority.
- `interactive`, **package delivery** (`skills.set: "portable"`, `delivery: "package"`) — the host
  invokes the same 12 portable skills as Codex/agy and reaches the MCP server, but has no driver
  primitive and no cross-session delivery. CodeBuddy is this shape (since 2026-12-15, human ruling
  option C — see below); Codex and agy have been it all along.
- `interactive`, **MCP-only** (`skills.set: "none"`) — the host receives the quay MCP server and NO
  skill. **No host is in this shape today.** It remains a legitimate fourth shape (an MCP client
  that only manages tasks needs the task tools and nothing else), and the value stays in the
  vocabulary so such a host is declarable — but it is no longer a claim anyone can make about
  CodeBuddy. ⛔ The two shapes are not interchangeable by editing a JSON field: whichever way a host
  moves, `host-parity-check` judges the DELIVERED TREE against the declaration, so a `none` host
  with a full skills tree reds exactly like a `portable` host with an empty one.

> **CodeBuddy: MCP-only → package delivery, 2026-12-15.** The earlier reading (2026-12-10) declared
> `skills.set: "none"` and asserted the absence — correct for its date, because skill delivery had
> never been MEASURED on that host. Phase 1 then measured it in isolated `HOME` /
> `CODEBUDDY_CONFIG_DIR` roots (`docs/evidence/codebuddy-skill-delivery-measurement.json`, six arms
> `passed`, `notEvaluated: []`), so the declaration follows the measurement. Two measurement
> disciplines from that round are now part of this guide:
> 1. **"mechanism exists" ≠ "delivered".** A manifest, a validator `valid:true`, or an install
>    command's exit code proves nothing on its own: `codebuddy plugin validate` accepts a manifest
>    naming an absent skill directory, and `codebuddy plugin install` printed a failure and exited 0.
>    Delivery is the INSTALL TREE (`skills/<name>/SKILL.md` per declared name) plus the host's own
>    `plugin list` row — never a validator verdict.
> 2. **A grant of execution surface is declared, not hidden.** What changed is authority, not
>    packaging: the host now carries `execute` / `loop-driver` / `drivers`, so `hosts.codebuddy._why`
>    states the scope (ALL 12, no per-host subset — a subset would be the second list that
>    `gap-host-skills-single-source` deleted) and each of those three skills states its fail-closed
>    clauses (`codebuddy-stage1-selfcheck.ts`'s `declaration.executionSkillsFailClosed` reds if the
>    wording disappears). `role` stays `interactive` throughout.

Do not claim `driver` for a host that has no subagent/session primitive. If a host can execute
tasks serially but cannot dispatch subagents, say so in every skill's `## Host mapping` and keep
the fail-closed wording required for `execute`, `loop-driver`, and `quay-task-to-plan`.

### Non-goals

- No host branch in `packages/quay/` or `packages/quay-native/`. `host-parity-check`'s
  `core.noAgyBranch` arm (rename/extend it when a new literal is added) exists to keep it that way.
- No second skill list. `portableSkills` / `hostOnlySkills` in `plugin/hosts.json` are the only
  lists; builders, installers, doctors, and tests read them.
- No copied skill bodies. A host package points at `plugin/skills/<name>` (symlink); if the host
  refuses escaping symlinks, the **installer** dereferences into a staging dir, not the repo.
- No "support" claim without a reading that can be false.

---

## 1. The single declaration: `plugin/hosts.json`

Add one `hosts.<id>` block. Never add a parallel list elsewhere.

```jsonc
"<host>": {
  "role": "interactive",                       // or "driver+interactive"
  "invocation": "$",                           // "/" or "$" — the host's skill invocation syntax
  "skills": {
    "set": "portable",                         // "all" (15 incl. host-only), "portable", or "none" (MCP-only)
    "delivery": "package",                     // "plugin", "package", or "none" (MCP-only)
    "packageRoot": "skills"                    // only when the host reads a package-root skills/
  },
  "mcp": {
    "kind": "user-level",                      // plugin | user-plugin | user-level
    "config": "~/.config/<host>/mcp.json",     // user-level config path (if any)
    "packageMcp": "plugin/<host>/mcp.json",    // package-carried declaration (if any)
    "projectConfig": false,                    // true only if the host HONORS a project config
    "projectConfigWhy": "measured <date> on <version>: ..." // required when false
  },
  "userInstall": { /* kind + commands/paths, measured */ },
  "devWorkspace": { /* optional: dev dogfood args + why */ },
  "skillBodyLimitBytes": 24000,                // ONLY if measured; keep "measuredOn"
  "verify": {
    "cmd": "bash plugin/scripts/<host>-stage1-selfcheck.sh",
    "exit": "0=pass / 1=fail / 3=not-evaluated"
  },
  "docs": ["AGENTS.md"]
}
```

Rules:

1. **`packageName` is a package-local rename only.** It is currently Codex-only because the Codex
   builder rewrites the copied skill's frontmatter. If the host's validator requires the folder
   name to equal `SKILL.md`'s `name:`, use the canonical `name` — a package that renames `init` to
   `quay-init` will fail strict validation (measured on agy 1.5.25, 2026-12-07).
2. **`projectConfig: false` requires a measured `projectConfigWhy`.** Do not write a dead config.
3. **`skillBodyLimitBytes` requires `skillBodyLimitWhy` with the version and date.** A constant
   copied from another host is not a measurement.
4. **`verify.cmd` must be runnable and three-valued.** Exit 3 means "could not evaluate", never
   "passed".

Readers of the declaration (do not add a sixth list):

- `plugin/scripts/host-doctor.ts` — machine state;
- `plugin/scripts/host-parity-check.ts` — repo state;
- `plugin/scripts/codex-plugin-package.ts` — package build/verify/install (Codex-form);
- `plugin/scripts/agy-plugin-install.sh` — package stage/install/verify (agy-form);
- `plugin/scripts/publish-dist-branch.sh` — artifact assertions and `--install-<host>`.

---

## 2. Phase 0 — measure before you encode

Write two read-only probes **first**. Do not encode a contract from documentation or from another
host's behavior.

| Question | How to measure | What "not evaluated" looks like |
|---|---|---|
| Which version is installed? | `<host> --version` | CLI absent → exit 3, not a version |
| Where does it discover skills? | a fixture git workspace with a skill + a real invocation | no loader record → not-evaluated |
| Which invocation syntax? | expand a known skill (`/name` vs `$name`) | a parse error is not a compatibility claim |
| Which MCP config locations? | create candidates (`project`, `plugin`, `user`) and read `<host> mcp list` | a config file that exists but is ignored is `readBy:false` |
| From which cwd is a server spawned? | a server that prints `process.cwd()` | spawn failure → not-evaluated |
| Which handshake? | JSON-RPC `initialize` (and any pre-handshake method) with tool count | timeout → not-evaluated |
| Does the validator accept the package? | `<host> plugin validate --strict --json <pkg>` | validator absent → not-evaluated |
| Is there a skill-body limit? | a controlled 24 000 / 24 001-byte fixture, read the loader's own record | not measurable → keep the constant **with `measuredOn`**, do not invent one |
| Are symlinks accepted? | install a package whose skill is a symlink escaping the package root | refusal is a measured constraint, not a bug |
| Is `~` expanded in MCP args? | register a server with `~` and inspect the spawned argv | not expanded → the installer must rewrite the path |
| What is the headless permission model? | run one headless turn that needs a command | auto-denial is a harness reading, not a skill failure |
| Does it have subagents / cross-session delivery? | one dispatch attempt + one message attempt | absent → declare serial/fail-closed |
| What does uninstall remove? | install, then uninstall, then read `<host> mcp list` | a pre-existing registration disappearing is a defect |

Deliverables:

- `plugin/scripts/<host>-compat-probe.ts` — discovery/acceptance, package shape, validator,
  per-skill verdicts, body limit, and a genuine **supported-skill positive control**.
- `plugin/scripts/<host>-mcp-path-probe.ts` — config locations, resolved command, effective cwd,
  JSON-RPC `initialize`, tool count.

Both must emit `--json` and a three-valued verdict. A missing/unauthenticated host is exit `3`
with a named reason. A probe that reports `compatible` because it could not read the host is a
defect (hard rule 3b).

---

## 3. Phase 1 — package and install

### Layout (package hosts)

```
plugin/<host>/plugin.json          # host's manifest; version tracks the repo
plugin/<host>/mcp_config.json      # STRICT JSON (no comments) when the installer reads it strictly
plugin/<host>/skills/<name> -> ../../skills/<name>   # canonical names; one policy
```

If the host rejects a symlink escaping the package root, keep the source as a symlink and make
the **installer** stage a dereferenced copy (`cp -RL`) into a temp dir. Do not commit a second copy.

### Installer (`plugin/scripts/<host>-plugin-install.sh`)

Required behavior:

1. validate the source package (strict mode when the host has one);
2. stage (dereference symlinks only if required) and rewrite only paths the host cannot resolve;
3. install;
4. register MCP **idempotently** — read `<host> mcp list` first, add only if absent;
5. verify the installed state (package skills, MCP row, version, and the runtime closure);
6. print every reading; exit `0/1/3`.

Modes: `--dry-run` (print the plan, write nothing), `--verify` (judge an existing install),
`--uninstall` (remove the package; **do not** remove an MCP registration the installer did not
create — require an explicit `--unregister`).

### Selfcheck (`plugin/scripts/<host>-stage1-selfcheck.sh`)

One command, three-valued, with both directions:

- positive: a real spawn from a **nested** workspace directory, a successful MCP initialize, and
  the host's own connect record naming the tool count;
- negative: missing/invalid config, package missing a declared skill, spawn failure, initialize
  failure, and unauthenticated host — each non-zero or explicitly `NOT-EVALUATED`.

### Runtime closure

If a portable skill body references a plugin-root tool, the package must carry the post-publish
file. Do **not** hand-maintain a bundle list: derive the required set from the post-rewrite skill
bodies using `plugin/hosts.json` → `skillRuntimeClosure` (the same ERE is read by the TypeScript
builder and the bash installer). The installer must copy each derived file into the staged package
and name every missing path.

---

## 4. Phase 2 — instruments and gates

### 4.1 Machine-side arm: `host-doctor.ts`

Add `doctor<Host>()`, dispatch it, and extend the host list (the file currently hardcodes
`['claude','codex','agy']`). Minimum checks:

| Check | Passes when | Missing input |
|---|---|---|
| `<host>.userInstall` | the measured install record/CLI row exists | not-evaluated |
| `<host>.pluginInstalled` | the package is listed / present on disk | failed if CLI present, not-evaluated if CLI absent |
| `<host>.skillsAvailable` | visible skills == the declared portable set (canonical names) | failed with the missing list |
| `<host>.skillBodyLimit` | no portable body exceeds the measured limit | passed only with a real byte reading |
| `<host>.liveMcpList` | a `<host> mcp list` row names the server | not-evaluated if CLI absent |
| `<host>.versionVsStableDist` | installed version == stable dist version | not-evaluated when either is unreadable |

A host with no skills and no versioned manifest (today: none) has a doctor adapter that judges the
ONE surface it owns: the user-level config parses, an enabled `quay` member exists, and its `args[0]`
RESOLVES (a resolvable source that is not the stable dist is a READING naming both paths — a dev
channel must be able to reach exit 0, hard rule 12), plus the CLI's own `mcp list` row. A missing
config, a missing CLI, or an unparseable config is `not-evaluated`, never `compatible`. ⚠️ A host
that gains package delivery must gain the package arms in §4.2 as well: the MCP-only adapter is a
subset, and leaving it as the whole judgement would let an empty package read as `compatible`.

`host-doctor` is **not** hermetic (it reads `$HOME`, spawns CLIs). Do not put it in the suite or
fan-in gates. It is a manual/scheduled instrument; a scheduled run must report exit 3 separately
from exit 1.

### 4.2 Repo-side arm: `host-parity-check.ts`

Add the host to `hosts.allDeclared`, add the token to `skills.hostMappingCoversAllHosts`, and add
package arms. Minimum checks:

- `<host>.packageFiles` — manifest + MCP declaration exist (an MCP-only host: the MCP declaration
  only, STRICT JSON, naming the stable dist and no machine-absolute path; a package host: ALSO the
  package manifest, whose skill list must be an explicit `./skills/<name>` array equal to the
  declaration, plus a package-root `.mcp.json` that agrees with the tracked declaration);
- `<host>.mcpOnly` (MCP-only hosts) — the declaration delivers no skill set AND the shipped tree
  carries no `skills/` and none of `execute` / `loop-driver` / `drivers`;
- `<host>.roleInteractive` — the role claim is still `interactive` (a host that quietly becomes
  `driver+interactive` has changed its authority, not its packaging);
- `<host>.skillsDelivered` — every `portableSkills` entry present under the package root;
- `<host>.runtimeClosure` — the derived runtime references resolve inside the package;
- `<host>.skillBodyLimit` — every portable body ≤ the declared limit;
- `skills.hostMappingCoversAllHosts` — every portable skill names all declared hosts;
- `core.noAgyBranch` (or its renamed successor) — extend the host-literal branch scan to the new
  host name;
- `docs.agentsMd` — `AGENTS.md` names the host;
- `docs.supportedHostPointers` — `README.md`, `plugin/README.md` and the init
  `host-install.md` reference each POINT at **this guide** (by repo-relative path) and the guide
  is readable; a missing pointer is `failed` naming the carrier, an unreadable carrier or guide is
  `not-evaluated` naming the file (three values, never a boolean);
- `hosts.verifyEntryPoints` — every declared `verify.cmd` exists (automatic across `hosts`).

This checker is hermetic and is wired into the static gate (`runner-static-gate.ts`,
`@static-tier always`), so every scoped run and full suite exercises it. Keep it that way.

### 4.3 Tests and negative controls

Required:

- `plugin/test/host-doctor.test.mjs` — a fully provisioned fixture is green; a missing CLI is
  not-evaluated; one broken host does not flip the others; canonical-name negative arm.
- `plugin/test/host-parity-check.test.mjs` — one skill missing ⇒ red naming it; a body over the
  limit ⇒ red with its byte count; corrupt `hosts.json` ⇒ not-evaluated/exit 3; restore ⇒ green.
- `plugin/test/host-skill-mapping.test.mjs` — extend `HOST_TOKENS`; every portable skill's
  `## Host mapping` names the new host; subagent-dependent skills state serial fallback and
  fail-closed.
- `plugin/test/<host>-stage1-adapter.test.mjs` — packaging, probe verdicts, handshake, selfcheck
  edges, and a remove-one-skill/restore arm.
- `plugin/scripts/checker-mutation-cases/host-parity-check.sh` — injection ⇒ red, restore ⇒ green.

A check that cannot go red is not a check. A check that treats unreadable input as pass is worse
(hard rule 3b).

### 4.4 Live behavior (opt-in)

Static discovery + handshake is **not** a behavior reading. Add
`plugin/test/<host>-recover-dispatch-live.test.mjs` (or the equivalent safety-boundary skill)
behind `QUAY_TEST_LIVE_<HOST>=1`. Unset ⇒ a named skip, never a pass. If the host is claimed as an
**execution** host, add a second opt-in eval that actually runs a fixture task through `execute`
(or `loop-driver`) and judges the task file, not the process exit code.

---

## 5. Phase 3 — skills, init surface, release

### 5.1 `## Host mapping` in every portable skill

Each portable `plugin/skills/<name>/SKILL.md` gets a row/column covering:
| Capability | Required content |
|---|---|
| invoke | the host's syntax (`/name`, `$name`, …) |
| subagent | fresh-context dispatch, or **serial in this session** |
| cross-session | available / not available — never silently omitted |
| MCP | how the server is registered and how the tool is spelled |
| plugin root | `${CLAUDE_PLUGIN_ROOT}` / package root / installed dir / stable dist |

⛔ A `skills.set: "none"` (MCP-only) host is deliberately NOT in these mappings: the section
describes SKILL delivery, and requiring an MCP-only host there would be a second, contradictory
declaration. ⚠️ That exclusion is now EMPTY in practice — CodeBuddy joined the mappings on
2026-12-15 — but the RULE is what the checker reads: `host-parity-check`'s
`skills.hostMappingCoversAllHosts` derives its required host list from each declaration's
`delivery` (plugin/package), so the next host that gains skills is required automatically and a
`none` host is never required. `plugin/test/host-parity-check.test.mjs` pins both directions.

`execute`, `loop-driver`, `drivers` and `quay-task-to-plan` must state the no-subagent serial
fallback and a fail-closed condition (the three execution-surface skills are additionally judged
clause-by-clause in `codebuddy-stage1-selfcheck.ts`'s `declaration.executionSkillsFailClosed`).

### 5.2 `quay init` surface

- `packages/quay/src/init/delivery-surface.ts` → `printInstallSteps()`: add a section that
  **detects before installing** (so an existing user-scope install is never duplicated).
- `packages/quay/src/init.ts`: update the `AGENTS.md` template and decide the `.agents/skills`
  policy (empty fallback vs dev symlinks) from a measurement, not from another host.
- Do not write a project-scoped MCP server unless the host honors it and the current decision
  allows it. A second project-level server definition pins a path and never converges.

### 5.3 Release and registration

- `plugin/scripts/publish-dist-branch.sh`: assert the host package + `hosts.json` are present in
  the artifact; add `--install-<host>` for an explicit local install.
- `plugin/scripts/capability-catalog-declarations.json`: register every new script (QUESTION,
  CADENCE, INVALIDATION, LAST_REAFFIRMED, MATCHING, CONSUMER where applicable).
- `plugin/shipped-set-baseline.json`: new shipped files are a deliberate growth; the baseline bump
  must be **committed** (the checker reads the committed/indexed baseline).
- `plugin/sh-census-baseline.json`: re-anchor only if the change moves the shell-line census, in a
  committed, `_reanchorLog`-recorded act.
- `AGENTS.md` / `plugin/README.md`: add a **pointer** to this guide and to `plugin/hosts.json`.
  Do not copy install recipes into them.

---

## 6. Acceptance checklist

Copy this into the task/PR. Every item must have a real reading.

- [ ] `plugin/hosts.json` declares the host; `host-parity-check --json` → `hosts.allDeclared`
      includes it; exit 0.
- [ ] `<host>.packageFiles`, `<host>.skillsDelivered`, `<host>.runtimeClosure`,
      `<host>.skillBodyLimit` all passed.
- [ ] `skills.hostMappingCoversAllHosts` names every portable skill and the new host.
- [ ] `core.noAgyBranch` (or successor) → 0 hits for the new host literal in Core code positions.
- [ ] `host-doctor --host <host> --json` → `compatible`, exit 0; missing CLI → exit 3.
- [ ] `<host>-stage1-selfcheck.sh` → PASS after a **real** spawn + initialize from a nested cwd.
- [ ] Negative controls: missing config, missing skill, spawn failure, initialize failure,
      unauthenticated — each non-zero or `NOT-EVALUATED`; restore → green.
- [ ] `host-doctor.test.mjs`, `host-parity-check.test.mjs`, `host-skill-mapping.test.mjs`,
      `<host>-stage1-adapter.test.mjs`, and the mutation case pass.
- [ ] `host-parity-check` is still `@static-tier always`; `host-doctor` is not in the suite.
- [ ] Artifact: `publish-dist-branch.sh --no-build --branch <probe>` carries
      `<host>/plugin.json`, `<host>/mcp_config.json`, `<host>/skills/*`, and `hosts.json`.
- [ ] New scripts declared in `capability-catalog-declarations.json`; shipped-set baseline
      committed; census re-anchored only if needed.
- [ ] Live behavior eval run once with `QUAY_TEST_LIVE_<HOST>=1` (or explicitly recorded as
      not-run, not as pass).
- [ ] `AGENTS.md` names the host; docs point at this guide; no recipe was copied.

---

## 7. Traps already measured in this repository

These cost real rounds. Treat them as constraints to measure, not folklore.

1. **Canonical names are not optional for strict validators.** agy 1.5.25 `plugin validate
   --strict` fails a skill folder whose name differs from `SKILL.md`'s `name:` (measured
   2026-12-07). Codex's `packageName` rewrite is Codex-only.
2. **Validator leniency is not installer leniency.** agy's validator accepts a `mcp_config.json`
   with comments while its installer reads strict JSON and silently drops the file (measured
   1.5.22/1.5.25). Commit strict JSON; assert the install report names the server.
3. **Symlink policy differs per host.** agy refuses a symlink escaping the plugin root; the
   installer dereferences into staging. Do not "fix" this by committing a second copy of the skill.
4. **`~` is not always expanded.** agy does not expand `~` in MCP args; the installer rewrites the
   staged copy only.
5. **Skill-body limits are real and version-specific.** agy 1.5.22 loads only the first 24 000
   bytes. `init` was 36 227 B and `execute` 29 234 B before compression; after moving references,
   `init` is 23 999 B and `execute` 9 499 B (2026-12-07 reading). Re-measure per version; do not
   copy the constant.
6. **Not every host has project-scoped MCP.** agy ignores `.agents/mcp_config.json` / `.mcp.json`
   (measured 1.5.22, 2026-12-04). A user-level registration is the only workspace-aware path; a
   plugin-level server inherits the plugin directory as cwd.
7. **Headless permission models differ.** agy headless print mode auto-denies `command`
   permission (measured 1.5.25, 2026-12-07), so a live eval needs
   `--dangerously-skip-permissions` paired with `--sandbox`. Without it, "the skill did nothing"
   is a harness reading, not a skill failure.
8. **Uninstall must not delete state it did not create.** A 2026-12-07 agy `--uninstall` removed a
   pre-existing user-level MCP registration; the installer now keeps it unless `--unregister` is
   explicit.
9. **Installed package and checkout can differ.** The repo runs `0.35.0-dev` while the installed
   agy/Codex package was `0.34.0` (2026-12-10 reading). Version equality is a reading; decide
   whether a mismatch is red (consumer) or a recorded skew (dev), and never hide it.
10. **Workspace skills may be a fallback, not an override.** Decide from a measurement whether an
    installed package's skills shadow `.agents/skills`; do not assume the workspace copy wins.

---

## 8. File map

| Concern | File | What to change |
|---|---|---|
| Single declaration | `plugin/hosts.json` | one `hosts.<id>` block; portable/host-only sets unchanged unless justified |
| Package | `plugin/<host>/plugin.json`, `mcp_config.json`, `skills/*` | manifest, strict-JSON MCP, symlinks |
| Build/install | `plugin/scripts/<host>-plugin-install.sh` (+ optional `<host>-plugin-package.ts`) | validate → stage → install → register → verify |
| Probes | `plugin/scripts/<host>-compat-probe.ts`, `<host>-mcp-path-probe.ts` | measured discovery/config/cwd/handshake |
| Selfcheck | `plugin/scripts/<host>-stage1-selfcheck.sh` | real spawn + initialize + negative controls |
| Machine judgment | `plugin/scripts/host-doctor.ts` | `doctor<Host>()`, dispatch, host list, version/limit checks |
| Repo judgment | `plugin/scripts/host-parity-check.ts` | declared list, mapping token, package/closure/body arms, core no-branch |
| Static gate | `plugin/scripts/runner-static-gate.ts` | only if a new hermetic checker is added; `host-parity-check` already runs |
| Mutation | `plugin/scripts/checker-mutation-cases/host-parity-check.sh` | red under injection, green on restore |
| Tests | `plugin/test/host-doctor.test.mjs`, `host-parity-check.test.mjs`, `host-skill-mapping.test.mjs`, `<host>-stage1-adapter.test.mjs` | positive + negative arms |
| Live eval | `plugin/test/<host>-recover-dispatch-live.test.mjs` | opt-in, named skip when unset |
| Skills | `plugin/skills/*/SKILL.md` | `## Host mapping`; serial + fail-closed for subagent skills |
| Init | `packages/quay/src/init/delivery-surface.ts`, `packages/quay/src/init.ts` | install-steps section, `AGENTS.md` template, `.agents/skills` policy |
| Publish | `plugin/scripts/publish-dist-branch.sh` | artifact assertions + `--install-<host>` |
| Registration | `plugin/scripts/capability-catalog-declarations.json` | every new script |
| Baselines | `plugin/shipped-set-baseline.json`, `plugin/sh-census-baseline.json` | committed re-anchor only when the measured totals change |
| Docs | `AGENTS.md`, `plugin/README.md`, this file | pointers, not copies |

---

## 9. Do not

- Do not add a host branch to Core or the Provider ABI.
- Do not commit a second copy of a skill body; symlink and dereference at install.
- Do not maintain a second skill list; read `plugin/hosts.json`.
- Do not encode a contract before measuring it (project MCP, `~`, validator leniency, append
  behavior, duplicate server precedence).
- Do not report a missing CLI, an unauthenticated host, or an unreadable record as `compatible`.
- Do not put a non-hermetic doctor in the suite or fan-in gate; schedule it.
- Do not add a shipped script without catalog registration and a committed shipped-set baseline.
- Do not let a "static skill listed" reading stand in for "the host executed a task".

---

## 10. References

- `plugin/hosts.json` — the single capability declaration.
- `plugin/scripts/host-doctor.ts` — machine-side, three-valued, per-host verdicts.
- `plugin/scripts/host-parity-check.ts` — repo-side parity, `@static-tier always`.
- `plugin/scripts/codex-plugin-package.ts` — the package build/verify/install precedent.
- `plugin/scripts/agy-plugin-install.sh` — the package stage/install/verify precedent.
- `plugin/scripts/agy-compat-probe.ts`, `agy-mcp-path-probe.ts` — the measurement precedent.
- `plugin/scripts/codebuddy-mcp-install.ts` (+ `.sh`) — the MCP-ONLY install precedent: a
  verbatim, idempotent merge into the user config, with entries it did not create left
  byte-identical.
- `plugin/scripts/codebuddy-stage1-selfcheck.ts` (+ `.sh`) — the stage-1 self-check precedent:
  isolated install + a REAL nested-cwd initialize whose tool count comes from the client's own
  proxied `tools/list`; since 2026-12-15 its declaration arms also COUNT delivered skills and judge
  the execution skills' fail-closed wording.
- `plugin/scripts/codebuddy-plugin-package.ts` (+ `codebuddy-plugin-install.sh`) — the package
  build/verify + install precedent for a host whose validator cannot judge delivery: the closure
  and `references/` patterns come from `plugin/hosts.json`, and the install is judged by the
  install TREE and the host's own `plugin list`, never by an exit code.
- `plugin/scripts/codebuddy-plugin-channel.sh` (+ `.ts`) — the CHANNEL precedent (task
  gap-codebuddy-skill-release-channel): `--status | --dev | --release`, five-valued
  (`release | dev | ambiguous | none | not-evaluated`). The host may hold both installs; at most ONE
  may be enabled, because two enabled copies load duplicated same-name commands (agy measured it,
  CodeBuddy reports `lastWarnedAmbiguousSkillNames`). ⛔ The reading is the ROW SET from the host's
  own `codebuddy plugin list` — measured 2026-12-16 on 2.191.3, that command exits **0** while
  printing two enabled `quay@…` rows, so its exit code cannot distinguish one channel from two.
  Switching enables the target first and then disables the rest, and PROVES the switch by re-reading.
- **Release wiring for a package host** (AC7 of the same task): `publish-dist-branch.sh` assembles
  the artifact's `<artifact>/codebuddy-package/` with
  `codebuddy-plugin-package.ts build --artifact-layout --root <artifact>` — AFTER the dist rewrite,
  because the artifact's skill bodies point at `scripts/dist/*.js` and its raw `.ts` is stripped. The
  artifact's own `codebuddy/` is the SOURCE package (symlinked skills) and is **not** installable:
  measured 2026-12-16, a marketplace install of that tree lands in the host cache with **0**
  `SKILL.md`. `release.yml`'s `verify-plugin-channel` job re-verifies the assembled package from the
  archived artifact and asserts its skill names equal the artifact's own `hosts.json`
  `portableSkills`.
- **The marketplace declaration is part of the channel identity.** `codebuddy plugin marketplace add
  -n <alias>` records the alias, but the CLI keys a marketplace by its MANIFEST `name` — two
  directory marketplaces whose manifests both say `name: "quay"` collapse into ONE listing and the
  second `plugin install quay@<alias>` fails with `✘ Marketplace '<alias>' is not ready` (measured
  2026-12-16 on 2.191.3, in one config dir). That is why `build --marketplace <name>` lets the dev
  channel's package declare `quay-dev` while the tracked declaration stays `quay`.
- `plugin/test/agy-recover-dispatch-live.test.mjs` — the opt-in behavior-eval precedent.
- `AGENTS.md` — the host-facing operating surface.
- `docs/references/external-consumer-cli-location.md` — the repo's "measured, dated, no second
  copy" documentation style.
