---
id: AC-1123
title: GOAL-933 的进度路径计量器必须以本仓库的退出码词汇表达「无法评估」：check.mjs 输出 NOT-EVALUATED 时须 exit
  3，否则四条 AC 会被判成被违反的需求
status: achieved
kind: criterion
goal: GOAL-933
criterion: node -e "const cp=require('child_process');const
  claims=['corpus','replay','counterfactual','evaluation','conclusion'];const
  bad=[];for(const c of claims){const
  r=cp.spawnSync(process.execPath,['experiments/progress-path-repair/check.mjs','--claim',c],{encoding:'utf8',maxBuffer:67108864});const
  out=String(r.stdout||'')+String(r.stderr||'');if(r.status===0||r.status===3)continue;if(r.status===null){bad.push(c+'
  was killed with no exit
  status');continue}if(out.indexOf('NOT-EVALUATED')>=0)bad.push(c+' reports
  NOT-EVALUATED but exits '+r.status+' — the goal gate resolves only exit 3 as
  not-evaluated, so an unmeasured claim is recorded as a violated
  requirement')}if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({claims:claims.length,notEvaluatedVocabulary:'ok'}))"
expect: 每个 claim 要么以 0 退出（有真实证据）要么以 3 退出（未评估）；任何「输出 NOT-EVALUATED 却以非 3 退出」的
  claim 使本判据转红。
origin: "criteria[AC-1118..AC-1121] 本轮 verdict 全为 fail，reason 均为 `acceptance
  failed (exit 2) — … RESULT NOT-EVALUATED`（check.mjs 自己的输出说未评估）；同一份 readings 里
  AC-1111 以 `not-evaluated (declared): acceptance failed (exit 3)` 记成
  not-evaluated，AC-1109 记成 `criterion-capability-unevaluable` ⇒ 闸门只把 exit 3
  读作未评估（代码侧同一条：packages/quay/src/core/acceptance-runner.ts:148 仅 `code ===
  3`，:385 明写 exit 2 不折算）。AC-1062 已为 GOAL-927 的计量器立过同一条规则，GOAL-933 的
  experiments/progress-path-repair/check.mjs 尚未遵守——其协议任务
  tasks/gap-progress-path-research-protocol.md 明确把「NOT-EVALUATED
  并返回非零」写成了实现要求，缺陷就是这样落地的。"
activatedAt: 2026-12-31T19:29:59.858Z
statusLog:
  - at: 2026-12-31T19:29:59.858Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-31T20:53:10.676Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-31T19:29:59.857Z
---
