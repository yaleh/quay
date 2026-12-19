---
id: gap-meta-goalacfromevidencekey-2
title: autoDrive 只引整个 `divergences` 数组时 goal_ac 落空：在办的 AC 再次读成没有 owner
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1001
---
## Finding
goalAcFromEvidenceKey short-circuits on parts.length<2, so an autoDrive whose evidenceKey is the bare AC-keyed array name ("divergences") files with no goal_ac — work queued for AC-994 is invisible to the AC→task ownership reading and its handler reports absent.

本轮读数（divergences.1.reason）= `"acceptance failed (exit 1) — gap-meta-coldstart-warmup-carrier-2.md names active AC-994 but declares no goal_ac"`，采于 2026-12-19T15:39:37Z，由 meta-driver 机械采集。
⚠️ 机制词 `goalAcFromEvidenceKey` 命中【已完成】任务：gap-meta-createautodrivetask.md[done]、gap-meta-goalacfromevidencekey.md[done]、gap-meta-resolveevidence.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs && node -e "const cp=require('child_process');const c=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-1001','--json','--root','.'],{encoding:'utf8'})).criterion;if(typeof c!=='string'||!c.trim()){console.error('AC-1001 criterion unreadable');process.exit(3)}const r=cp.spawnSync('bash',['-c',c],{encoding:'utf8',stdio:['ignore','pipe','pipe']});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exit(r.status===0?0:1)"` ⇒ The bare-array evidenceKey case lands goal_ac from the unique AC id named in the item title (0 or >=2 distinct ids still yield null, never a guess), the already-queued task gap-meta-coldstart-warmup-carrier-2 is backfilled, and AC-1001's repo-wide invariant reads zero unlinked queued tasks.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-autodrive-goal-ac.test.mjs`
- `tasks/gap-meta-coldstart-warmup-carrier-2.md`
- `tasks/gap-meta-goalacfromevidencekey-2.md`