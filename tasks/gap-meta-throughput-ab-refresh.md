---
id: gap-meta-throughput-ab-refresh
title: "throughput-ab producer write mode bypasses the refresh routine's
  promotion gate: an evaluated:false measurement can replace the production
  carrier"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-977
---
## Finding
The refresh routine refuses to promote any evaluated:false measurement, yet plugin/scripts/throughput-ab.ts's documented entry point writes that same carrier unconditionally — so a below-floor measurement can overwrite an evaluated carrier; the incumbent carrier is exactly that state (its candidate.evaluated=false is why AC-968/970/973/974/975 read not-evaluated and why AC-977 stays bound to a superseded producer blob). Make the producer refuse to replace an EXISTING carrier with a not-fully-evaluated document, naming the refusal and leaving the bytes unchanged (explicit force flag if a human really wants the downgrade), while keeping --no-write and fully-evaluated writes exactly as they are.

本轮读数（divergences.AC-977.reason）= `"acceptance failed (exit 1) — carrier was produced by plugin/scripts/throughput-ab.ts@e23db67b1e84 but the producer on disk is 4db349d767d9 -> re-measure before judging any AC against this carrier"`，采于 2026-12-12T22:33:50Z，由 meta-driver 机械采集。
⚠️ 机制词 `throughput-ab-refresh` 命中【已完成】任务：gap-ac972-throughput-routine-witness-anchor.md[done]、gap-goal918-throughput-ab-carrier-freshness-refresh.md[done]、gap-goal918-throughput-ab-producer-binding.md[done]、gap-meta-call-ac-972-gitignored-quay-config-yml.md[done]、gap-meta-guardrailsblock.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC
- [x] `node --test --test-reporter=tap --test-name-pattern 'write mode must not replace an evaluated carrier with a not-evaluated measurement' plugin/test/throughput-ab.test.mjs > /tmp/meta-throughput-write-guard.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/meta-throughput-write-guard.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);if(!p||+p[1]<1||!f||+f[1]!==0){console.error('expected >=1 passing and 0 failing; got pass='+(p&&p[1])+' fail='+(f&&f[1]));process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ With an existing fully-evaluated carrier and a below-floor measurement written through the producer's write mode, the carrier stays byte-identical and the refusal names its reason; a fully-evaluated measurement still writes; the named behavioural test passes with zero sibling failures.

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）—— 实跑 `pass=1 fail=0`；把 `judgeCarrierWrite` 的降级臂改成 `allowed: true` 后同一命令 `not ok 1` / `# fail 1`，`git checkout --` 还原后复绿（同一会话内两向读数）。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 —— 复用 `throughput-ab-refresh-routine.ts:637` 的同一判据（`evaluated === true`）落在生产者的写入路径上，未新增例程、未新增轨道（DoD 未在旁新建机制）。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-throughput-ab-refresh.md`

## Dark Axis
该轴仍暗,理由:本次改动只在既有脚本内新增一个纯判定函数（judgeCarrierWrite）与一个 CLI 开关，未新增模块、包或导入边——L_D/L_G 没有可读的增量，本轮未运行 archguard，故不给出数值读数。
