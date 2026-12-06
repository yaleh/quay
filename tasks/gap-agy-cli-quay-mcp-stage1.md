---
id: gap-agy-cli-quay-mcp-stage1
title: Share Quay operator skill and MCP service with agy CLI in a project-scoped MVP
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-build-dist-missing-gomemlimit-unbounded-esbuild-service
---
## Proposal

Share the existing Quay operator skill and provider-neutral Quay MCP service with Google Antigravity CLI (`agy`) through a small project-scoped adapter and installable agy packaging surface. Keep the existing Quay Provider ABI and task operations unchanged; do not add an agy Provider or host-specific branches to Quay Core. The stage succeeds only when an installed agy can discover/accept the skill and launch the configured Quay MCP server from a nested project directory through a successful JSON-RPC initialize handshake. Measure actual agy compatibility and path resolution before encoding their contracts.

## Plan

1. On the target environment, probe the installed `agy` version and empirically test discovery/acceptance of the current Quay operator skill, including metadata, invocation constraints, symlink handling, and packaging behavior. Include a genuine supported-skill positive control; report missing agy as not-evaluated/failure, never compatibility.
2. Measure how agy resolves project MCP configuration and command/cwd when invoked from a nested project directory. Exercise the existing Quay MCP server and compare the project configuration path with the plugin packaging path where applicable; record the observed contract rather than assuming relative-path semantics.
3. Add the smallest agy-specific project config, skill packaging/manifest, and `bash plugin/scripts/agy-stage1-selfcheck.sh` (or final named equivalent). Share the canonical Quay skill/policy instead of copying it; adapt only agy-specific metadata or invocation details that the probe proves necessary.
4. Add focused positive and negative tests for skill compatibility, path resolution, spawn, initialize, invalid/missing configuration, and packaging validation. Register any new shipped script/tool in the capability catalog and its outline/laydown surface.
5. Run the self-check and installed agy validator against the real configuration and packaging. Keep resident sessions, ACP, dispatch, automated lifecycle authority, and broader development-loop support out of scope.

## AC

- [x] `node plugin/scripts/agy-compat-probe.ts --json` (or final named equivalent) reports the actual installed `agy --version` and whether the existing Quay operator skill is discovered and accepted, including unsupported metadata, invocation, symlink, or packaging behavior. Its tests show a genuine supported-skill positive control; missing agy and probe errors produce explicit not-evaluated/failure output and nonzero status, not a compatible verdict.
- [x] `node plugin/scripts/agy-mcp-path-probe.ts --project <fixture-or-real-project> --cwd <nested-directory> --json` (or final named equivalent) launches the configured existing Quay MCP server and records configuration location, resolved command, effective cwd, and JSON-RPC initialize result. It compares project configuration with plugin packaging paths as applicable and pins only the experimentally observed resolution behavior.
- [x] `bash plugin/scripts/agy-stage1-selfcheck.sh` exits 0 only after actual agy spawn plus successful MCP initialize from the tested nested cwd. Its negative-control tests prove nonzero results for missing/invalid config, process spawn failure, and initialize failure.
- [x] The agy plugin surface passes the installed validator in strict mode (for example, `agy plugin validate --strict <path>`) and packages the shared Quay operator skill plus MCP configuration without a second policy copy or any agy/provider/host branch in Quay Core; automated checks fail on either policy duplication or Core host branching.
- [x] Focused tests pass for positive and failure/negative controls, and adding a shipped script/tool is accompanied by passing catalog declaration, outline, and laydown registration checks. The exact test command and observed installed agy/validator versions are printed by the verification run.

## DoD

The deliverable is complete only after the real, project-scoped agy configuration and installable packaging have been validated by the installed agy tooling, and agy running from a nested project directory has spawned the existing provider-neutral Quay MCP server and completed JSON-RPC initialize. The committed probes and focused tests must distinguish unsupported or unobserved behavior from success, and the self-check must fail closed on configuration, spawn, or handshake errors. Files and fixture-only tests without the real nested-cwd operation do not satisfy DoD; Quay Core and its Provider ABI remain agnostic to agy.

## Evidence

Environment read, not assumed: `agy --version` → `1.5.22`; the same binary's language server logs `Language server version: 1.5.23`; `agy plugin validate` is the validator shipped with that install.

- AC1 — `node --experimental-strip-types plugin/scripts/agy-compat-probe.ts --json` → exit 0, `verdict: compatible`, `agy.version: 1.5.23`, `discovery: passed` citing the loader's own record `printmode.go:965] Print mode: expanded slash command "quay-task-operator" (skill)`, `positiveControl: passed` on a genuinely supported fixture skill, `packaging: passed` (`agy plugin validate --strict` exit 0). Missing client → exit 3 `not-evaluated`; unauthenticated → exit 3; `--no-live` → exit 3 with the packaging reading still reported (tests B3/B4/B5).
- AC2 — `node --experimental-strip-types plugin/scripts/agy-mcp-path-probe.ts --project . --cwd packages/quay/src --json` → exit 0, `verdict: compatible`; measured spawn cwd: user-level = the nested session dir (`packages/quay/src`), plugin-level = the INSTALLED plugin dir (shim-measured, not documented); `initialize: {ok:true, protocolVersion:"2024-11-05", serverInfo:{name:"quay-core"}}`, 29 tools; handshake order `server/discover` → `-32601 Method not found` → `initialize` (agy's own sequence). Configuration locations recorded: user `~/.gemini/config/mcp_config.json` (read), project `.agents/mcp_config.json` / `.mcp.json` (IGNORED — `agy mcp list` lists none of them, measured; the probe reports `readByAgy:false`).
- AC3 — `bash plugin/scripts/agy-stage1-selfcheck.sh` → exit 0: agy launched from `packages/quay/src` exits 0, reports that nested cwd, and leaves agy's OWN connect record `~/.gemini/antigravity-cli/mcp/quay/*.json` = 29 tool schemas; the installed package's own server leaves 2 (bootstrap tools only, because plugin-scoped servers run with the plugin dir as cwd). Negative controls, all non-zero: missing `mcp_config.json` → FAIL (D1), a copied (non-symlink) policy → FAIL (D2), no client → exit 3 NOT-EVALUATED (D3), a session that leaves no connect record → FAIL (D4).
- AC4 — `agy plugin validate --strict --json plugin/agy` → exit 0, `skills:1 mcpServers:1`, only a "no logo" note. The packaged skill is a symlink resolving to `plugin/skills/quay-task-operator` (no second copy: zero literal `SKILL.md` under `plugin/agy`), and a positional grep for `\b(agy|antigravity)\b` over `packages/quay/src` + `packages/quay-native/src` returns 0 code-position hits. Pinned by tests A2/A4 and by the self-check.
- AC5 — `node --test plugin/test/agy-stage1-adapter.test.mjs` → 20/20 pass (A1-A5 packaging, B1-B6 skill verdicts, C1-C5 path/handshake, D1-D4 self-check edges); `bash plugin/scripts/capability-catalog.sh --summary` → `421 scripts | 421 declared | 0 unclassified` (2026-12-04 reading; re-read after merging develop: `427/427/0`); scoped gate `bash scripts/test.sh --for-task gap-agy-cli-quay-mcp-stage1 --allow-thin` → exit 0 (56 tests pass), `sh-census-check` still at its 6578 embedded-interpreter baseline (2026-12-04 reading; develop later re-anchored the chain), `tmp-leak-pairing-check` / `test-isolation-check` green.

Measured agy contract (the reason the packaging has this shape — every line from the runs above, none from documentation):
- skills: `.agents/skills` is resolved from the WORKSPACE root (the enclosing git root), so a nested cwd still sees it; a symlinked skill directory is accepted exactly like a real one.
- MCP: only a USER-level (`~/.gemini/config/mcp_config.json`) and a PLUGIN-level (`plugins/<name>/mcp_config.json`) location exist; there is NO project-scoped MCP config.
- spawn cwd: user-level inherits the session cwd; plugin-level inherits the installed plugin directory — so only the user-level registration can see `.quay/config.yml` (the plugin's own declaration serves bootstrap tools).
- handshake: `server/discover` (MCP 2026-07-28) with a `-32601` fallback to classic `initialize`.
- packaging: `agy plugin install` refuses a symlink escaping the plugin root, does not expand `~` in `args`, and (measured) silently DROPS an `mcp_config.json` that contains comments which `validate` accepts — hence the tracked file is strict JSON and the self-check requires the install report to name the server.

2026-12-07 re-verification (after merging develop — the branch had been 480 commits behind):
- `bash plugin/scripts/agy-stage1-selfcheck.sh` → exit 0, `PASS (agy 1.5.25)`; the installed client was upgraded between runs, and the probes/self-check still read `compatible`, so the verdict does not hinge on the 1.5.22/1.5.23 build.
- `agy-compat-probe.ts --json` and `agy-mcp-path-probe.ts --project . --cwd packages/quay/src --json` → both exit 0 `compatible` (29 tools, initialize ok); `agy plugin validate --strict --json plugin/agy` → exit 0, `skills:1 mcpServers:1`.
- `worker-driver --verify-run` → `classification: green`, scoped gate exit 0 (56 tests). Anti-drift Touches check: 11 files, all declared.
- The previous round's suite red (`publish-dist-branch-closure-gate.test.mjs` → `baseline publish must succeed`) was a STALE-BRANCH artifact, not a defect here: that test file was retired/deleted on develop in `8b1cb76f4` (2026-12-06), while this branch, still 480 commits behind, kept running it. After merging develop the file no longer exists and the red is gone.

2026-12-07 SUITE-RED FIX ROUND (the prior `exited-not-landed` true cause — both failures were THIS task's delta, not environmental):
- `plugin/test/codex-mcp-sync-detached-stale-dist.test.mjs` → `--repo-layout stamp must succeed` failed with `plugin/agy/plugin.json: unreadable: ENOENT`. The synthetic repo-layout fixture enumerates the build-carrier set BY HAND, and this task added a build carrier (`plugin/agy/plugin.json` is a `VERSION_CARRIERS` member because `agy plugin validate --strict` rejects a manifest with no `version`). Fixture now writes that carrier, plus an assertion that it is actually stamped to the tag version — so "the abort was silenced" and "the carrier is judged" stay distinguishable.
- Sibling sweep (hard rule 5b) found the same class twice more: `scripts/stamp-version.test.ts` (exact `buildCarriers` expected list) and `scripts/version-consistency-check.test.ts` (`CARRIER_ENTRY_COUNT` 14→15 + `ALL_PATHS` + both count docstrings). The second was 14-red / 34 tests before the fix, 34/34 green after; the third's twin (`plugin/scripts/checker-mutation-cases/version-consistency-check.sh`) was already updated in the prior round and re-run green here.
- `packages/quay/test/kernel-regex-escape.test.mjs` ④ → `exactly one file may spell the escape body; found ["packages/quay/src/kernel/regex-escape.ts","plugin/scripts/agy-mcp-path-probe.ts"]`. The new probe carried an inline `replace(/[.*+?^${}()|[\]\\]/g, …)` copy; it now imports `escapeRegExp` from the `./regex-escape.ts` plugin shim, so the leaf remains the only declaration site AND the only body spelling. Both failing tests re-run green individually (6/6 and 2/2).
- ⚠️ fan-in's delta-relatedness hint reported BOTH failures as UNRELATED — wrong in both cases. The hint compares the failing test file against the delta's one-hop imports; it cannot see that a NEW file in the delta enters a repo-wide scan surface (the escape-body census) or is enumerated by a hand-written fixture.
- `scripts/stamp-version.test.ts` retains 2 PRE-EXISTING reds, proven not mine by a single-variable control: develop's own carrier table (no agy) run against this real git tree produces the same `.codex-plugin/plugin.json: ENOENT` default-root failure, and the "carrier table declared in ONE module" assertion reds on a pristine `git archive develop` tree. That file is outside the suite glob (`scripts/*.test.ts`), which is why develop never noticed them.
- Real-tree readings after the fixes: `scripts/version-consistency-check.ts` → exit 0, `All 15 carriers == resolveVersion(VERSION,'tracked') == 0.32.0-dev (over 12 files)`; `capability-catalog.sh --summary` → `427 scripts | 427 declared | 0 unclassified | 420 ship`; `laydown-set-check.sh` → `laydown_set_green: green`, `syntax_ok: yes`; `agy-mcp-path-probe.ts --help` still resolves the new import (exit 0).

该轴仍暗,理由: 本次只新增一个配置型插件包（plugin/agy: 2 个 JSON + 1 个符号链接）与三个独立探针脚本，未改动 packages/ 的任何模块依赖边，L_D/L_G 无新增结构可读（archguard 需先全仓 analyze，本任务不引入依赖结构）。

## Touches

- tasks/gap-agy-cli-quay-mcp-stage1.md
- AGENTS.md
- plugin/agy/plugin.json (new)
- plugin/agy/mcp_config.json (new)
- plugin/agy/skills/quay-task-operator (new; symlink to ../../skills/quay-task-operator, no policy copy)
- plugin/scripts/agy-compat-probe.ts (new)
- plugin/scripts/agy-mcp-path-probe.ts (new)
- plugin/scripts/agy-stage1-selfcheck.sh (new)
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/agy-stage1-adapter.test.mjs (new)
- scripts/version-carriers.ts
- scripts/stamp-version.test.ts (the hand-listed build-carrier fixture + the new carrier)
- scripts/version-consistency-check.test.ts (the hand-listed carrier-entry fixture + the new carrier)
- plugin/scripts/checker-mutation-cases/version-consistency-check.sh
- plugin/test/codex-mcp-sync-detached-stale-dist.test.mjs (the hand-listed repo-layout carrier fixture + the new carrier)

## Blocker

**2026-12-06T23:35:14.801Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: --repo-layout stamp must succeed:
- run_id：wk-prod-anchor
- session_id：cb3b3cc6-44b1-4cd9-80f2-e6055782cc83
