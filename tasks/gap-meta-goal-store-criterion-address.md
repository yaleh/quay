---
id: gap-meta-goal-store-criterion-address
title: "A goal AC's criterion must never be judged on a goal worktree that is
  behind the goal branch: AC-1064 and AC-1062 read fail on tree 7a7d0a7e and
  pass 15 minutes later on 034808cb"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1064
---
## Finding
The evaluation point does not guarantee the criterion worktree is at the goal branch tip: `goal gate` judged GOAL-927's AC-1064 and AC-1062 on tree 7a7d0a7e (predating AC-1062's timeoutMs and the arm's exit-3 fix) at 01:03Z and passed both on tree 034808cb at 01:18Z, so a driver can report a false `fail` that the next refresh erases, and the worktree is still one commit behind goal/GOAL-927 (HEAD 65a4c975c vs f86d1aabe).

本轮读数（divergences[7].reason）= `"acceptance failed (exit 1) — GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1062"`，采于 2026-12-25T00:53:45Z，由 meta-driver 机械采集。
⚠️ 机制词 `goal-store-criterion-address` 命中【已完成】任务：gap-ac1061-owner-declares-wrong-goal-ac.md[done]、gap-capability-ac8-production-face-scans-draft-acs.md[done]、gap-goal927-ac-record-timeoutms.md[done]、gap-meta-goal-criterion-runtime-carrier-root.md[done]、gap-routine-architecture-analysis-god-function-creategoalstore.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1064 --json --dry-run --root /data/home/yale/work/quay | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);const p=j.payload||{};const v=j.verdict||p.verdict;const t=p.treeSha||null;const cp=require('child_process');let tip=null;try{tip=cp.execFileSync('git',['rev-parse','goal/GOAL-927^{tree}'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch(e){}const ok=(v==='pass'&&!!t&&!!tip&&t===tip)||(v==='not-evaluated'&&!!t&&!!tip&&t!==tip);console.log(JSON.stringify({verdict:v,evaluationTree:t,branchTipTree:tip,evaluationRoot:p.evaluationRoot,ok}));process.exit(ok?0:1)})"` ⇒ Exit 0 only when the AC-1064 verdict was produced on the goal/GOAL-927 branch-tip tree, or the gate refused as not-evaluated instead of judging a stale tree; it fails whenever the gate can emit pass/fail from a tree that is not the tip (today: verdict pass on tree 034808cb while the tip tree is d65ddd52).

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/goal-store-criterion-address.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-checks.ts`
- `packages/quay/src/core/goal-store-sweep.ts`
- `packages/quay/test/gap-meta-goal-store-criterion-address.test.mjs`
- `tasks/gap-meta-goal-store-criterion-address.md`

## Dark axis (ADR-007)
- L_D: goal-store-criterion-address importer-modules=3, import-statements=4 (goal-store.ts / goal-store-checks.ts / goal-store-sweep.ts; `grep -rn 'from "./goal-store-criterion-address'` measured 2026-12-25 in the task worktree) — the one derivation stays ONE, and this task added no new module edge (branch-model.ts was already this module's dependency; the diff's only new import is `goalBranchName` from it).
- L_G 该轴仍暗,理由:archguard_analyze 未在本 worker 会话内运行（无本轮 cycles/god-modules 读数）；本改动不新建模块、只向既有 case 追加判断，新增边 = 0
