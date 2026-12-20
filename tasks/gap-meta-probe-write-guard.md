---
id: gap-meta-probe-write-guard
title: probe-write-guard must not void a whole meta-driver round when another
  driver writes a tracked task file during the probe
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The FILE-ONLY guard treats any newly-dirty tracked file between its before/after snapshots as the probe's own write, so a legitimate task-file write by a concurrent driver voids the entire meta round (drivers.meta.lastRoundOutcome=failed, consecutiveFailedRounds=2; the recorded violation was tasks/gap-ac1024-role-carrier-criterion-address-binding.md, a task another mechanism owns) and every proposal/decision/task from that round is silently dropped.

本轮读数（drivers.meta.consecutiveFailedRounds）= `2`，采于 2026-12-20T19:49:13Z，由 meta-driver 机械采集。
⚠️ 机制词 `probe-write-guard` 命中【已完成】任务：gap-ac214-upgrade-face-refresh-and-mechanical-freshness-trigger.md[done]、gap-c-quote-sibling-path-emitters-unswept.md[done]、gap-meta-driver-snapshot-tracked-changes-reference-error.md[done]、gap-productize-deep-semantic-dedup-scan-routine.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

结论：既有机制就是 `plugin/scripts/probe-write-guard.ts`（那些 done 任务修的是它的 import/落点，不是归因规则）。⇒ 修它，⛔ 未新建并行机制。`.quay/meta-driver-round.jsonl` 里 `probeWroteFiles` 共 5 次：4 次是 `tasks/*.md`、1 次是 `.quay/routine-findings.jsonl`——两个路径都属【其它写面拥有的载体】。

## AC（draft）
- [x] `node -e "const fs=require('fs'),cp=require('child_process');const t='plugin/test/probe-write-guard-concurrent-writer.test.mjs';if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the attribution witness has not been produced');process.exit(3)}const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:67108864});const o=String(r.stdout||'');if(r.status!==0){console.error('witness red exit '+r.status+'\n'+o.slice(-1500));process.exit(1)}if(!/# Subtest: .*concurrent/i.test(o)){console.error('no concurrent-writer arm: the round-voiding clause is asserted, not measured');process.exit(1)}const subs=(o.match(/# Subtest: /g)||[]).length;if(subs<2){console.error('only '+subs+' subtest(s) — the witness must carry both the concurrent-writer arm and a probe-write negative arm');process.exit(1)}if(!/(probe'?s own write|negative control|negative arm)/i.test(o)){console.error('no negative arm: a write actually made by the probe is not shown to still be rejected');process.exit(1)}console.log(JSON.stringify({witness:t,subtests:subs,ok:true}))"` ⇒ A concurrent driver's task-file write during the probe spawn leaves the round's proposals/decisions/tasks intact, while a write actually made by the probe still voids the round; both behaviours are witnessed by a green test run.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 判据实跑（worktree `gap-meta-probe-write-guard`，提交 `9915b3d87`）：`{"witness":"plugin/test/probe-write-guard-concurrent-writer.test.mjs","subtests":5,"ok":true}`（exit 0）。5 条子测：①concurrent——真 git 仓库里另一写面写 `tasks/*.md` ⇒ `violations=[]` 且 `externallyWritten` 留痕；②negative arm——探针自己写 `plugin/scripts/probe-owned.ts` ⇒ 仍判违约；③negative arm——快照读不出 ⇒ `null`（⛔ 不当「无违约」）；④路径前缀枚举按目录、不按文件名关键词；⑤真 `runMetaRound` + `probeArgv` 桩（写者是**另一个进程**）：轮 `state=verified`、`probeWroteFiles` 缺席、`probeWritesAttributedToOtherMechanisms=["tasks/…"]`、`proposalsOffered=1`（该轮提案未被丢弃）。
- 判据能取假（负控制，实跑）：把 `isExternallyWrittenPath` 的实现改成 `return false`（归因失效）后重跑同一 witness ⇒ 子测①⑤变红（`actual:'failed'` vs `expected:'verified'`）；还原后 5/5 绿。
- 实现：`probe-write-guard.ts` 新增 `EXTERNALLY_WRITTEN_PREFIXES`（`tasks/` `goals/` `adr/` `meta/` `.quay/`）、`isExternallyWrittenPath`、`attributeProbeWriteViolations`；`meta-driver.ts` 用它，并把不可读快照改成 `not-evaluated`（硬规则 3b：旧写法继续解析探针输出，等于把「读不出」当成「合格」），成功轮 fact 里新增 `probeWritesAttributedToOtherMechanisms`（归因留痕，⛔ 不静默吞掉）。`probe-routine.ts` 删掉自己的 `tasks/`-only 局部 allowlist，消费同一判定（同一缺陷的兄弟实例，硬规则 5b）。
- 已知残留盲点（文件头已写明）：Linux 不在 inode 上记录写者，spawn 结束后 fd 已关闭 ⇒ 无法做事后进程归因；因此探针若写 `tasks/**.md` 这类 ABI 载体，本守卫看不见——那类写入归 task store 自己的写面/状态事件，⛔ 本守卫不冒充覆盖它。

## Dark axis (ADR-007 per-milestone reading)

- L_D code:doc — `phase-declare --ld-reading` over this branch's own diff (`git diff --numstat develop...HEAD` @ dc5b40a75): docLines=0 codeLines=258 ratio=0 verdict=PASS (flagged=false, exit 0).
- L_G archguard — `archguard-runner` (archguard 0.1.45, /data/home/yale/work/archguard/dist/cli/index.js) on this worktree: directoryCycleCount=0 entitySccCount=0 in all 6 scopes (src, scripts, quay-native-src, quay-github-src, quay-backlog-src, experiments-scripts), directoryCyclesEvaluated=true, verdict PASS (exit 0). Counting basis: TS discovery parses `.ts` only, so the scripts scope reads sourceFiles=390 vs git ls-files=606 — this reading is the parsed import graph, not the unparsed files.

## Touches
- `plugin/scripts/probe-write-guard.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/probe-routine.ts`
- `plugin/test/probe-write-guard-concurrent-writer.test.mjs`
- `tasks/gap-meta-probe-write-guard.md`

## Blocker

**2026-12-20T21:16:31.571Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：747b1e3b-4b97-49fb-b880-72bbe0edee07
