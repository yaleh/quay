---
id: AC-989
title: Quay task extraction and full-history report production carrier
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs');const
  p='.quay/report-goal-920.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('report
  carrier unavailable: '+e.message);process.exit(3)}const
  ok=d&&d.goal==='GOAL-920'&&d.maintenance&&d.report&&d.delivery&&d.maintenance\
  .allTasks===true&&d.maintenance.incrementalDirtySections===true&&d.report.ful\
  lHistory===true&&d.report.snapshotHash&&d.report.citationsValidated===true&&d\
  .delivery.cli===true&&d.delivery.mcp===true&&d.delivery.webUi===true;if(!ok){\
  console.error('report carrier does not prove GOAL-920 full-history
  maintenance, generation, and
  delivery');process.exit(1)}console.log(JSON.stringify({goal:d.goal,maintenanc\
  e:d.maintenance,report:d.report,delivery:d.delivery}))\""
expect: 生产载体 `.quay/report-goal-920.json` 可读且声明 GOAL-920；其 maintenance 必须证明全
  task store 扫描、dirty section 增量维护与覆盖/失败读数，其 report 必须证明冻结全历史 snapshot、citation
  校验和版本一致性，其 delivery 必须证明 CLI、MCP、Quay Web UI 读取同一报告载体。缺文件或任一字段缺失必须分别读为
  not-evaluated/失败，不能把空值当成功。
origin: 用户 2026-12-16 批准 GOAL-920：Quay 负责全量 task 语义维护、完整报告生成与 Web UI
  交付；目标需先有可读取的生产载体验收条件。
activatedAt: 2026-12-16T09:28:29.492Z
statusLog:
  - at: 2026-12-16T09:28:29.492Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-16T19:30:01.573Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-16T09:28:29.492Z
---
