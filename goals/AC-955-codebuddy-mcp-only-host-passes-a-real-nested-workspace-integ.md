---
id: AC-955
title: CodeBuddy MCP-only host passes a real nested-workspace integration selfcheck
status: achieved
kind: criterion
goal: GOAL-917
criterion: "node -e 'const
  fs=require(\"node:fs\"),cp=require(\"node:child_process\"),p=\"plugin/scripts\
  /codebuddy-stage1-selfcheck.sh\";if(!fs.existsSync(p)){console.error(\"missing
  CodeBuddy stage1 selfcheck: \"+p);process.exit(1)}const
  r=cp.spawnSync(\"bash\",[p,\"--json\",\"--require-phase0\",\"docs/evidence/co\
  debuddy-phase0-measurement.json\"],{encoding:\"utf8\"});if(r.error||r.status!\
  ==0){console.error(r.error?.message||(r.stdout||\"\")+(r.stderr||\"\"));proce\
  ss.exit(r.status||1)}process.stdout.write(r.stdout||\"PASS\\\\n\")'"
expect: The stage-1 selfcheck consumes the Phase 0 report and proves CodeBuddy
  can start the Quay MCP server from a nested workspace, complete JSON-RPC
  initialize, and expose the declared task-management tools. It reports PASS
  only on real connected evidence; missing CLI, config, spawn, initialize, or
  tools is failed or not-evaluated with a named reason. The check uses isolated
  state and does not install into or rewrite the current user's CodeBuddy
  configuration. No driver or code-execution capability is claimed.
origin: Human decision on 2026-12-10 selected CodeBuddy as MCP-only; Claude Code
  remains the sole host whose drivers execute tasks.
activatedAt: 2026-12-10T03:44:57.358Z
statusLog:
  - at: 2026-12-10T03:44:57.358Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-10T10:34:13.032Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-10T03:44:57.358Z
---
