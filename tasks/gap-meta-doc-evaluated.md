---
id: gap-meta-doc-evaluated
title: AC-1007 must honor report validate's tri-state instead of folding a
  definitive invalid verdict into not-evaluated
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1007
---
## Finding
`quay report validate --json` exits 1 for a readable report with a DEFINITIVE `evaluated:false` and 3 for absent/unreadable (packages/quay/src/cli/report.ts:647), but goals/AC-1007's criterion maps ANY nonzero exit to NOT-EVALUATED/exit 3 — so a report the validator definitively rules invalid can never read as fail, and AC-1007 has held `not-evaluated` for 47 consecutive rounds.

本轮读数（divergences[1].reason）= `"not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: report validate --json exit 1"`，采于 2026-12-20T22:46:04Z，由 meta-driver 机械采集。
涉及机制关键词：`doc.evaluated`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e 'const cp=require("child_process");const run=a=>{const r=cp.spawnSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts"].concat(a),{encoding:"utf8",maxBuffer:134217728});return {status:r.status,out:String(r.stdout||""),err:String(r.stderr||"")}};const v=run(["report","validate","--json"]);if(v.status!==0&&v.status!==1){console.error("not evaluated: report validate is not answering (exit "+v.status+"): "+(v.err.trim()||v.out.trim()).slice(0,300));process.exit(3)}let doc;try{doc=JSON.parse(v.out)}catch(e){console.error("not evaluated: report validate --json output is not JSON: "+e.message);process.exit(3)}if(doc.state!=="ok"||doc.present!==true){console.error("not evaluated: no readable report (state="+JSON.stringify(doc.state)+") — the mapping is not exercisable this round");process.exit(3)}if(doc.evaluated!==false){console.log(JSON.stringify({skipped:"report currently validates as evaluated=true",state:doc.state}));process.exit(0)}const g=run(["goal","gate","AC-1007","--dry-run","--json"]);let gate;try{gate=JSON.parse(g.out)}catch(e){console.error("not evaluated: goal gate --dry-run output is not JSON: "+e.message);process.exit(3)}if(gate.verdict!=="fail"){console.error("UNMET: report validate answered a DEFINITIVE evaluated=false (state=ok) while AC-1007 reads verdict="+JSON.stringify(gate.verdict)+" reason="+JSON.stringify(String(gate.reason||"").trim().slice(0,300))+" — the definitive invalid verdict is not being judged as fail, so this AC either can never fail or is being made to pass by weakening its criterion");process.exit(1)}console.log(JSON.stringify({verdict:gate.verdict,docEvaluated:doc.evaluated}));'` ⇒ Exit 0 exactly when AC-1007's own gate reports verdict=fail while `report validate --json` answers a definitive evaluated=false (state=ok). Today it exits 1 (verdict=not-evaluated), and it still exits 1 if someone instead makes the AC pass unconditionally — the repair must let the judge say fail, not make the check disappear.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1007-goal-920-冻结后的旧报告必须保留并读为-stale-且一份报告只能使用单一完整-extraction-命名空间.md`
- `tasks/gap-meta-doc-evaluated.md`