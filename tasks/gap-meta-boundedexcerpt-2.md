---
id: gap-meta-boundedexcerpt-2
title: stdout 只留尾部摘录会丢掉多臂判据自己写在中段的 FAIL 臂名 ⇒ reason 每轮只知道「1 fail」而不知是哪个臂
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1101
---
## Finding
withFailureOutput 对 stdout 用 ends="tail"（只保留末尾摘要），而多臂判据把逐臂 PASS/FAIL 行放在中段、汇总行放在尾部 ⇒ 失败臂名结构性不可见，AC-1101 已连续 3 轮因此在 reason 里无法点名失败臂（本轮 reason 标出 1541 字符被丢弃，存活尾部只有 NEGATIVE/ANTIROLLBACK 与汇总）。stderr 那一半早已按 both-ends 修过（gap-meta-boundedexcerpt），stdout 这一半是同源兄弟实例。

本轮读数（divergences.AC-1101.reason）= `"acceptance failed (exit 1) — … [truncated, 1541 chars of stdout omitted] apse, malformed JSON, cursor binding); cursor outcomes ok/cross-scope/foreign-report/foreign-analysis/foreign-query/malformed PASS ANTIROLLBACK legacy claims default/schema/snapshot/latest unchanged; the 3 contract module(s) present among 12 domain module(s) with 54 import declaration(s), none reaching the report service, the model host or the plugin layer domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)"`，采于 2026-12-30T11:27:54Z，由 meta-driver 机械采集。
⚠️ 机制词 `boundedExcerpt` 命中【已完成】任务：gap-meta-boundedexcerpt.md[done]、gap-meta-finalizeorphandispatch.md[done]、gap-meta-touches-overbroad.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --input-type=module -e 'const {withFailureOutput}=await import("./packages/quay/src/core/acceptance-runner.ts");const pad="detail-".repeat(20);const lines=["domain-history contract --check"];for(const a of ["IMPORT","SURFACE","FIXTURE","REFUTATION"])lines.push("PASS          "+a+" "+pad);lines.push("FAIL          DOCS DOC-ARM-TOKEN "+pad);for(const a of ["CAPABILITIES","NEGATIVE","ANTIROLLBACK"])lines.push("PASS          "+a+" "+pad+pad);lines.push("","domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)");const r=withFailureOutput("acceptance failed (exit 1)",{stdout:lines.join(String.fromCharCode(10)),stderr:""});if(!r.includes("DOC-ARM-TOKEN")){console.error("the FAIL arm line was dropped by the excerpt: "+r);process.exit(1)}if(r.length>500){console.error("reason exceeds 500 chars: "+r.length);process.exit(1)}console.log("FAIL arm name survives the excerpt: "+r.length+" chars")'` ⇒ 一条位于长 stdout 中段的带标签 FAIL 行在折叠后仍出现在 reason 里，且 reason 仍 ≤ FAILURE_REASON_MAX_CHARS、仍带可见的截断标记（今天该命令 exit 1：臂名被丢弃；修好后 exit 0）

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- **红先行**（worktree 未改动的树，逐字同一 AC 命令）：exit 1，reason 里没有 `DOC-ARM-TOKEN`，存活尾部只有 `… [truncated, 1775 chars of stdout omitted] … ANTIROLLBACK … domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)` —— 中段 FAIL 臂名与它前后的 PASS 臂一起被尾部保留吃掉了。
- **修后**（同一命令）：exit 0，reason 恰 500 字符（= `FAILURE_REASON_MAX_CHARS`），开头就是 `FAIL DOCS DOC-ARM-TOKEN detail-…`，随后是可见标记 `[truncated, 1775 chars of stdout omitted]`，末尾仍是 `7 pass · 1 fail · 0 not-evaluated (exit 1)` —— 臂名与汇总**同时**存活。
- **判据可取假（变异实测，非声明）**：① 把 stdout 分支退回 tail-only（删掉 `salientFailureLines(outRaw)` 实参）⇒ `A4 [AC-1101]` 与 `A4 [control: many long failure lines]` 变红（2 pass / 2 fail）；② 把谓词改成位置无关的 `/FAIL/i` ⇒ `A4 [control: 'FAIL' inside a PASS line's detail]` 变红（3 pass / 1 fail）；两次变异按 sha256 逐字节还原（restored: IDENTICAL）。
- **回归面**：`packages/quay/test/acceptance.test.mjs` 的 A3+A4 共 9/9 通过（A3 的 5 条 stderr/stdout 旧臂全绿，未改语义）。
- **修的是同一机制，没有并行件**：`boundedExcerpt` 多了一个 `salient` 通道，`withFailureOutput` 的 stdout 分支传 `salientFailureLines(outRaw)`；`gap-meta-boundedexcerpt.md` 的 Evidence 明写「stdout 仍 tail-only 不变」，本任务正是它点名的兄弟实例。另两个 done 任务（gap-meta-finalizeorphandispatch / gap-meta-touches-overbroad）的正文不含 `boundedExcerpt`，与本机制无关。
- **stderr 半边不动**：其成因通常是首行（`UNMET: …`），both-ends 已覆盖；salient 只从 stdout 提取，避免与 stderr 的 head 通道争同一份预算。
- **标题规范化**（本任务写面的一个附带事实）：`## AC（draft）`/`## DoD（draft）` 改为标准 `## Acceptance Criteria`/`## Definition of Done` —— `extractSection` 只认精确标题（`packages/quay/src/kernel/extract-section.ts:46`），旧标题下 `task_check` 读到 `acTotal:0`（execute→done 闸门对 AC 失明，硬规则 3b 型的「读不懂伪装成通过」）。

## 暗轴（ADR-007）
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, files=856, edges=2858, kernelChecked=true, gateLayerViolations=0（PASS；改动只在两个函数体内新增一个纯函数 + 一个行首正则，未新增/删除 import 边，三个结构量与 headBaseline 逐项相同）

## Touches
- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/test/acceptance.test.mjs`
- `tasks/gap-meta-boundedexcerpt-2.md`