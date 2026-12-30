---
id: gap-meta-frontmatter-ref-extraction
title: Scope AC-1110's runtime-carrier ref extraction to the criterion field so
  provenance prose cannot refute an achieved AC
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1110
---
## Finding
AC-1110 extracts .quay/<name>.<ext> tokens from each AC's entire frontmatter and requires them to exist at the goal worktree root, so AC-1061 is flagged red only because its origin prose cites .quay/gate-events.jsonl; its criterion reads no such carrier.

本轮读数（divergences.5.reason）= `"acceptance failed (exit 1) — UNMET: 1 of 4 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-1061 reads .quay/gate-events.jsonl which is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-926"`，采于 2026-12-30T17:16:59Z，由 meta-driver 机械采集。
涉及机制关键词：`frontmatter-ref-extraction`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e 'const cp=require("child_process");const g=JSON.parse(cp.execFileSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts","goal","show","AC-1110","--json","--root","."],{encoding:"utf8",maxBuffer:67108864}));const crit=typeof g.criterion==="string"?g.criterion:"";if(!crit.trim()){console.error("NOT-EVALUATED: AC-1110 criterion unreadable");process.exit(3)}const r=cp.spawnSync("sh",["-c",crit],{encoding:"utf8",maxBuffer:134217728});if(r.status!==0){console.error("UNMET: AC-1110 still red (exit "+r.status+"): "+String(r.stderr||"").slice(0,400));process.exit(1)}let j=null;try{j=JSON.parse(String(r.stdout||"").trim().split(String.fromCharCode(10)).pop())}catch(e){}if(!j||!(j.judged>=1)){console.error("UNMET: the repaired reading judged "+JSON.stringify(j)+" in-scope AC(s) - a narrowed-to-empty population passes vacuously");process.exit(1)}console.log(JSON.stringify({ac1110:"green",judged:j.judged}))'` ⇒ AC-1110's own criterion exits 0 on the live store and still reports judged>=1, i.e. it is green because prose-only refs no longer count, not because its population collapsed to zero.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md`
- `tasks/gap-meta-frontmatter-ref-extraction.md`