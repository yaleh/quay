---
id: gap-agy-cli-quay-mcp-stage1
title: Share Quay operator skill and MCP service with agy CLI in a project-scoped MVP
status: todo
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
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

- [ ] `node plugin/scripts/agy-compat-probe.ts --json` (or final named equivalent) reports the actual installed `agy --version` and whether the existing Quay operator skill is discovered and accepted, including unsupported metadata, invocation, symlink, or packaging behavior. Its tests show a genuine supported-skill positive control; missing agy and probe errors produce explicit not-evaluated/failure output and nonzero status, not a compatible verdict.
- [ ] `node plugin/scripts/agy-mcp-path-probe.ts --project <fixture-or-real-project> --cwd <nested-directory> --json` (or final named equivalent) launches the configured existing Quay MCP server and records configuration location, resolved command, effective cwd, and JSON-RPC initialize result. It compares project configuration with plugin packaging paths as applicable and pins only the experimentally observed resolution behavior.
- [ ] `bash plugin/scripts/agy-stage1-selfcheck.sh` exits 0 only after actual agy spawn plus successful MCP initialize from the tested nested cwd. Its negative-control tests prove nonzero results for missing/invalid config, process spawn failure, and initialize failure.
- [ ] The agy plugin surface passes the installed validator in strict mode (for example, `agy plugin validate --strict <path>`) and packages the shared Quay operator skill plus MCP configuration without a second policy copy or any agy/provider/host branch in Quay Core; automated checks fail on either policy duplication or Core host branching.
- [ ] Focused tests pass for positive and failure/negative controls, and adding a shipped script/tool is accompanied by passing catalog declaration, outline, and laydown registration checks. The exact test command and observed installed agy/validator versions are printed by the verification run.

## DoD

The deliverable is complete only after the real, project-scoped agy configuration and installable packaging have been validated by the installed agy tooling, and agy running from a nested project directory has spawned the existing provider-neutral Quay MCP server and completed JSON-RPC initialize. The committed probes and focused tests must distinguish unsupported or unobserved behavior from success, and the self-check must fail closed on configuration, spawn, or handshake errors. Files and fixture-only tests without the real nested-cwd operation do not satisfy DoD; Quay Core and its Provider ABI remain agnostic to agy.

## Touches

- tasks/gap-agy-cli-quay-mcp-stage1.md
- .agents/mcp_config.json
- AGENTS.md
- plugin/skills/quay-task-operator/SKILL.md
- plugin/ag y (new explicit agy plugin manifest and MCP config paths to be selected after probing; replace this entry with concrete paths before implementation)
- plugin/scripts/agy-compat-probe.ts
- plugin/scripts/agy-mcp-path-probe.ts
- plugin/scripts/agy-stage1-selfcheck.sh
- plugin/scripts/capability-catalog-declarations.json
- plugin/scripts/capability-catalog.sh
- plugin/OUTLINE.md
- plugin/test/agy-stage1-adapter.test.mjs