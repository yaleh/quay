---
id: AC-954
title: CodeBuddy Phase 0 的兼容与 MCP 路径测量可重复执行并保留真实读数
status: achieved
kind: criterion
goal: GOAL-917
criterion: "node -e 'const
  fs=require(\"node:fs\"),cp=require(\"node:child_process\");for(const p of
  [\"plugin/scripts/codebuddy-compat-probe.ts\",\"plugin/scripts/codebuddy-mcp-\
  path-probe.ts\"]){if(!fs.existsSync(p)){console.error(\"missing CodeBuddy
  probe: \"+p);process.exit(1)}const
  r=cp.spawnSync(process.execPath,[\"--experimental-strip-types\",p,\"--json\",\
  \"--assert-measured\"],{encoding:\"utf8\"});if(r.error||r.status!==0){console\
  .error(r.error?.message||(r.stdout||\"\")+(r.stderr||\"\"));process.exit(r.st\
  atus||1)}process.stdout.write(r.stdout||\"\")} '"
expect: Both probes run successfully and emit measured JSON. The record
  distinguishes this user's current unconfigured state from isolated integration
  readings; it records CodeBuddy version, tested MCP config scopes, server
  command/cwd, JSON-RPC initialize and tool count. Any dimension that cannot be
  read is explicitly not-evaluated with a reason. Probing must not write the
  current user's ~/.codebuddy configuration or call a model service.
origin: Human decision on 2026-12-10 selected CodeBuddy as an MCP-only
  task-management host; this AC measures Phase 0 before the install and
  declaration design is locked.
activatedAt: 2026-12-10T03:44:56.050Z
statusLog:
  - at: 2026-12-10T03:44:56.050Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-10T05:15:16.198Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-10T03:44:56.049Z
timeoutMs: 60000
---
