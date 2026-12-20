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

## Acceptance Criteria
- [x] `node -e 'const cp=require("child_process");const run=a=>{const r=cp.spawnSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts"].concat(a),{encoding:"utf8",maxBuffer:134217728});return {status:r.status,out:String(r.stdout||""),err:String(r.stderr||"")}};const v=run(["report","validate","--json"]);if(v.status!==0&&v.status!==1){console.error("not evaluated: report validate is not answering (exit "+v.status+"): "+(v.err.trim()||v.out.trim()).slice(0,300));process.exit(3)}let doc;try{doc=JSON.parse(v.out)}catch(e){console.error("not evaluated: report validate --json output is not JSON: "+e.message);process.exit(3)}if(doc.state!=="ok"||doc.present!==true){console.error("not evaluated: no readable report (state="+JSON.stringify(doc.state)+") — the mapping is not exercisable this round");process.exit(3)}if(doc.evaluated!==false){console.log(JSON.stringify({skipped:"report currently validates as evaluated=true",state:doc.state}));process.exit(0)}const g=run(["goal","gate","AC-1007","--dry-run","--json"]);let gate;try{gate=JSON.parse(g.out)}catch(e){console.error("not evaluated: goal gate --dry-run output is not JSON: "+e.message);process.exit(3)}if(gate.verdict!=="fail"){console.error("UNMET: report validate answered a DEFINITIVE evaluated=false (state=ok) while AC-1007 reads verdict="+JSON.stringify(gate.verdict)+" reason="+JSON.stringify(String(gate.reason||"").trim().slice(0,300))+" — the definitive invalid verdict is not being judged as fail, so this AC either can never fail or is being made to pass by weakening its criterion");process.exit(1)}console.log(JSON.stringify({verdict:gate.verdict,docEvaluated:doc.evaluated}));'` ⇒ Exit 0 exactly when AC-1007's own gate reports verdict=fail while `report validate --json` answers a definitive evaluated=false (state=ok). 实跑通过：2026-12-21 生产根 exit 0（`{"verdict":"fail","docEvaluated":false}`）；该判据本身能取假（改坏映射即红）的对照读数见 `## Evidence`。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）——生产根 exit 0；把 AC-1007 判据里的 `else if(v.status===1)bad.push(...)` 分支删掉（即修复前「任何非零 exit 都折进 ne」）后，同一条判据 exit 1、AC-1007 的 gate verdict 由 `fail` 退回 `not-evaluated`。命令与两次读数见 `## Evidence`。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制——三值映射已在 `goals/AC-1007-….md` 的判据本身修好（sibling task `gap-meta-validatedocument`，status done，其 Evidence 记录的就是这次 criterionExit 3→1 的修复；goal 文件的两次提交 `c061a6c03` + `94f8eb770`）。本任务分支对 `packages/`、`plugin/` 与该 goal 文件均零改动，未新建任何并行机制。

## Evidence

### 1. 判据实跑通过（生产根读数）
- 根：`/data/home/yale/work/quay`，HEAD `125af264c`（`develop == author`）。
- 判据原样执行（`## Acceptance Criteria` 里的那条 `node -e`）→ **exit 0**，stdout `{"verdict":"fail","docEvaluated":false}`。
- 同轮直接读数 `quay goal gate AC-1007 --dry-run --json`：`verdict=fail`、`cause=null`，reason = `UNMET: report validate --json returned status=1: the report is READABLE and validate definitively rejects it (state=ok, evaluated=false) — the report was built under a different contract version than this code`。
- `quay report validate --json` 本身：`state=ok`、`present=true`、`evaluated=false`、退出 1 —— 三值契约（evaluated⇒0 / state=ok 且 evaluated=false⇒1 / state≠ok⇒3）与 `packages/quay/src/cli/report.ts` 一致。
- gate-events 时间线（`.quay/gate-events.jsonl`，item_id=AC-1007）：`2026-12-20T22:30:15Z`、`22:47:36Z`、`22:48:43Z` 为 `not-evaluated`（旧判据折叠 exit 1）；`2026-12-20T23:05:31Z` 起为 `fail` —— 修复生效的分界点。

### 2. 判据能取假（mutation 对照，同一轮）
- 镜像根 `/tmp/ac1007-mut-3533132`：`.quay`/`packages`/`plugin`/`tasks`/`adr`/`meta` 均指向生产，只有 `goals/` 是副本（隔离变异，生产文件不动）。
- **对照**（副本未变异）：同一条判据 → exit 0，`{"verdict":"fail","docEvaluated":false}`。
- **变异**：只删除 AC-1007 判据里的 `else if(v.status===1)bad.push(…)` 一行（复现修复前的折叠）→ 同一条判据 → **exit 1**，stderr = `UNMET: report validate answered a DEFINITIVE evaluated=false (state=ok) while AC-1007 reads verdict="not-evaluated" … the definitive invalid verdict is not being judged as fail`。
- 变异只落在副本；生产的 goal 文件与 develop byte-identical（本分支对该文件 `git diff` 为空）。

### 3. 修复已在位：本案是重复立案，未新建机制
- 同一缺陷载体已被 sibling task `gap-meta-validatedocument`（status `done`）修好：它的 Evidence 记录 BEFORE `criterionExit=3` / AFTER `criterionExit=1`，与本轮生产读数一致。goal 文件自创建以来只有两次改动，都是它：`c061a6c03`「map report validate's three-valued exit contract (exit 1 = UNMET, exit 3 = NOT-EVALUATED)」、`94f8eb770`（把 message 里可执行样式的 `exit 1` 改成 `status=1`，满足 `criterion-failure-attribution-check`）。
- 因此本任务没有需要新写的实现：本分支对代码树零改动，唯一改动是任务体本身（tick + 证据 + 判据标题从 `（draft）` 改为 store 的 done 闸能识别的规范标题）。

### 4. 同族扫描（硬规则 5b：修一个实例后在同一载体找其余适用点）
- `grep -l 'report validate' goals/*.md` → **1**（仅 AC-1007）。
- `grep -l 'status!==0' goals/*.md` → **13**；其中把非零退出归入 `ne`/NOT-EVALUATED 形态的共 4 个（AC-1004 / AC-1006 / AC-1007 / AC-1011）。逐个核对：AC-1004 的 `r.status!==0` 归 `bad`、AC-1006 的 witness `r.status!==0` 归 `bad`、AC-1011 的 `r.status!==0` 归 `bad` —— 只有 AC-1007 曾把 `exit 1` 折进 `ne`，且已修。无第二个实例需要一并修。

## Touches
- `goals/AC-1007-goal-920-冻结后的旧报告必须保留并读为-stale-且一份报告只能使用单一完整-extraction-命名空间.md`
- `tasks/gap-meta-doc-evaluated.md`

## Dark axis（ADR-007）
- L_D 该轴仍暗,理由:本任务只校验既有判据的退出码映射（文档载体），未改 packages/ 任何模块、依赖边或新增模块，L_D/L_G 无增量可读
