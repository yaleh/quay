---
id: AC-990
title: Cold-start warmup produces complete validated multi-workspace coverage
  and useful partial reports
status: active
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs');const
  p='.quay/report-goal-920-coldstart.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('cold-st\
  art carrier unavailable: '+e.message);process.exit(3)}const
  ok=d&&d.goal==='GOAL-920'&&d.benchmark&&d.benchmark.batchSize===10&&d.benchma\
  rk.concurrencyTested&&d.warmup&&d.warmup.allWorkspaces===true&&d.warmup.compl\
  ete===true&&d.warmup.fairnessVerified===true&&d.warmup.restartVerified===true\
  &&d.partialAccess&&d.partialAccess.availableDuringWarmup===true&&d.partialAcc\
  ess.promotedToLatestOnlyWhenComplete===true&&d.report&&d.report.actualClaudeM\
  apReduce===true&&d.report.citationsValidated===true;if(!ok){console.error('co\
  ld-start carrier does not prove measured multi-workspace warmup, resumable
  fair progress, partial report access, and final Claude
  report');process.exit(1)}console.log(JSON.stringify({goal:d.goal,benchmark:d.\
  benchmark,warmup:d.warmup,partialAccess:d.partialAccess,report:d.report}))\""
expect: 生产载体 `.quay/report-goal-920-coldstart.json` 可读并绑定 GOAL-920；必须记录
  10-section batch 与 4/8/16 并发实测及 raw usage，所有目标 workspace 的全量 frozen snapshot
  最终覆盖（成功或显式 deferred/excluded，不能静默丢项），recent-first 与 aging/fair
  backlog、checkpoint resume 均有真实运行证据；warmup 期间可读取带 snapshot/coverage/partial
  标记的报告预览，但只有所有 eligible sections 完整且实际 Claude map/reduce、citation validation
  成功后才提升正式 latest。费用/用户/预算字段不得成为产品状态。
origin: 用户 2026-12-17 明确要求：基于 160-section benchmark 实施跨项目冷启动机制，优先最新数据但公平处理旧
  backlog，冷启动可访问部分报告；已测 batch=10、并发16 160/160 成功 65.9s，单次并发臂结果只作为 initial
  operating point。
activatedAt: 2026-12-16T20:35:20.107Z
statusLog:
  - at: 2026-12-16T20:35:20.107Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-16T21:40:33.463Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-18T00:32:21.249Z
    from: achieved
    to: active
    actor: goal-cli
    reason: ""
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-18T00:32:21.248Z
---
