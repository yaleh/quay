---
id: gap-ac1102-antirollback-arm-demands-cycle-closing-report-edge
title: AC-1102 判据今日红（7 pass · 1 fail）：ANTIROLLBACK 臂仍要求 snapshot.ts 存在「唯一一条」指向
  report/report-snapshot.ts 的 report 边，而 AC-1103 已为破 {report,
  semantic/domain-history} 目录环把 carrier SHAPES 移进 semantic/carrier-types.ts ⇒ 同一
  GOAL 的两条 AC 判据互斥；且该判据不在 test.sh 里、无人复跑，故 2 个提交后静默变红
status: ready
labels:
  - gap
  - defect
  - domain-history
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1102
---
## Proposal

**本轮读数（先证据，后结论）**：`node scripts/analysis/domain-history-snapshot.mjs --check` → `7 pass · 1 fail · 0 not-evaluated`，**exit 1**。唯一红的臂：

```
FAIL  ANTIROLLBACK  LEGACY-OR-DIRECTION-BROKEN: snapshot.ts reaches the report layer through [] —
      the ONE permitted edge is the carrier reader (report/report-snapshot.ts)
```

红的**不是**「依赖方向错了」，而是该臂一条**子断言过时**：`scripts/analysis/domain-history-snapshot.mjs:717-721` 要求 `snapshot.ts` 恰好有 1 条 report 边且必须 `endsWith("report/report-snapshot.ts")`；今日树里该边是 **0** 条，于是 `reportEdges.length !== 1` 判红。同一臂**其余部分今天是绿的**：禁止边清单（`:697`：report-service / report-model-call / model-host / plugin / experiments）零命中，legacy claims snapshot/schema/latest 三项重放校验全过。

**为什么「0 条」才是正确的**（这条决定了哪种修法合法）：`packages/quay/src/report/report-service.ts:59,63` 现在 import `semantic/domain-history/analyzer.ts` 与 `semantic/domain-history/snapshot.ts`，即方向是 `report → semantic/domain-history`。若再让 `snapshot.ts` 有一条回 `report/` 的边，`{report, semantic/domain-history}` 就闭成 2 元目录环，被常设守卫 `packages/quay/test/directory-cycle.test.mjs`（对 `packages/quay/src` 全图 Tarjan 求 SCC，`KNOWN_DIRECTORY_SCCS = []`）判红。这正是 AC-1103 的 `c0fe97f42` 干的事，commit message 原文：「carrier SHAPES moved to the leaf semantic/carrier-types.ts: the report→domain-history runtime edge had closed a directory cycle with the old type edge back into report/」。今日 `snapshot.ts:100-104` 只剩 `import type { AuthorityCarrier, CarrierTaskFields } from "../carrier-types.ts";`。**⇒ 「恢复那条边」的修法不合法**：它会让 AC-916 的常设守卫变红。

**兄弟实例（硬规则 5b：缺陷成簇，先查兄弟）——两处，都写在这里以免执行者踩**：
1. `scripts/analysis/domain-history-runtime.mjs:595` 的 DIRECTION 臂判的是 `/\/report\/|\.\.\/report/.test(spec)` ⇒ 命中即「the domain slice must not reach the report layer: the dependency is report → semantic/domain-history」。即 **AC-1103 一侧要求「一条 report 边都不许有」，AC-1102 一侧要求「必须有恰好一条」——同一 GOAL 的两条 AC 判据互斥**。本判据自己的头注释（`:38-42`）写的也只是禁止边那条，过时的只有 `:717-721` 这条额外子断言。
2. **该兄弟臂有盲区，别拿它当「已覆盖」**：`domain-history-runtime.mjs:583` 的 `seams = ["analyzer.ts","contract.ts","registry.ts","capabilities.ts"]` **不含 `snapshot.ts`** ⇒ 正是本次回归从它眼皮下溜过的原因。今日 `node scripts/analysis/domain-history-runtime.mjs --check` = `23 pass · 0 fail (exit 0)`，它看不见这条边。
3. **它的正则不能照抄**：`/\.\.\/report/` 对 `snapshot.ts:98` 的 `from "../report-plan.ts"` 会**误报**——该 specifier 解析到 `packages/quay/src/semantic/report-plan.ts`（语义层叶子，与域切片同父目录），**不在** `packages/quay/src/report/` 下。今日域切片对 `report/` 目录的边确实是 0 条（`../../report/` 零命中），唯一 report-ish 的 specifier 就是这个不该被判的口径。照抄正则会造出第二种假红。

**为什么之前那次修复没守住**（前任务 `gap-domain-history-authority-aware-snapshot` 已 `done`；AC-1102 于 2026-12-29T21:23:43Z 由 goal-driver 记 `I2: criterion pass`）：不是实现退步，而是**两条 AC 的验收载体不相交且无人互跑**——
- AC-1102 载体：`bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs && node scripts/analysis/domain-history-snapshot.mjs --check`
- AC-1103 载体：`bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs && node scripts/analysis/domain-history-runtime.mjs --check`（`c0fe97f42` 里「checker 21/21 arms」指的是**运行时** checker，不是本判据）

`grep -rln 'domain-history-snapshot.mjs' --include=*.mjs --include=*.ts --include=*.sh --include=*.yml .` 今日**只命中脚本自身**——这条判据不在 `scripts/test.sh` 的 glob 里，也不被任何测试、CI 或兄弟 AC 调用。臂于 `eeb5f4a49` 加入，仅 2 个提交之后的 `c0fe97f42` 就把该边移走，那一刻没有任何东西复跑它。**⇒「判据绿过」只是「那一刻绿过」，它不是测量。** 本任务要同时修断言与这条逃逸通道。

**修法（逐条限定；⛔ 不许把判据改软）**：
1. 把 `:717-721` 那条子断言改写成**当前正确的不变量**，且三个分量缺一不可：
   - **负臂**：域模块任何指向 `packages/quay/src/report/` 的边（含旧 `../../report/report-snapshot.ts`）⇒ 按名判红；谓词必须**解析 specifier 到真实路径**后判目录归属，不是正则猜 `/report/`（避开上节第 3 条的 `../report-plan.ts` 误报）。
   - **正臂**：`snapshot.ts` 必须仍从语义叶子 `../carrier-types.ts` 取 carrier SHAPE——删掉这条复用、自造一份 carrier 形状必须判红。没有正臂，删掉断言语句就能让臂变绿。
   - **保留** `:697` 禁止边清单**五项一项不减**。
2. 该臂自带注入式检测控制（与本文件其它臂同一手法）：把旧 `../../report/report-snapshot.ts` 注入一份模块副本，要求谓词**按名**报出；同时未注入的真树仍 pass。用产物证明「读不懂 ⇒ 不假装绿」（硬规则 3b）。
3. 跨 AC 交叉核对：`node scripts/analysis/domain-history-runtime.mjs --check`、`bash scripts/test.sh packages/quay/test/directory-cycle.test.mjs` 一并跑绿，三个读数 + `{report, semantic/domain-history}` 环的读法记进 Evidence。
4. **堵住「没人复跑」这条逃逸通道**：让 `plugin/test/domain-history-snapshot.test.mjs` 真的调用 `node scripts/analysis/domain-history-snapshot.mjs --check`（或等效地把判据纳入 `scripts/test.sh` 覆盖），并**用一次注入实测**证明它现在会被拽红、撤回后回绿。⛔ 只加注释/文档不算。

⛔ 边界：不新增 driver kind；不改 `--check` 的 0/1/2/3 退出码语义；不删臂、不删禁止项、不把 `--check` 降为文件存在性检查；不改 AC-1102 的 criterion/expect 文本。本任务**不要求**改产品源码 `packages/quay/src/**`——若执行者认为非要改产品源码（例如把 carrier reader 下移语义层）才能两全，先退回 `needs-human` 并写明待裁定的那一句（「域切片是否必须经 report/ 取 carrier reader」），不得自行扩大范围。

<!-- dedup-ref --> 关联但不合并：`gap-domain-history-authority-aware-snapshot`（done，AC-1102 原实现，本任务修它留下的过时子断言）、`gap-domain-history-shared-report-runtime`（done，AC-1103，正是造成互斥的那次重构）。查重：`grep -rl 'goal_ac:[[:space:]]*AC-1102' tasks/` 只命中前者且为 `done` ⇒ 非重复，按「已完成的认领不是重复」立案。粒度：`task-granularity-advice.ts --touches scripts/analysis/domain-history-snapshot.mjs --touches plugin/test/domain-history-snapshot.test.mjs` 返回 `peers: []` ⇒ 无 Touches 冲突，独立立案。

## Acceptance Criteria

- [x] `node scripts/analysis/domain-history-snapshot.mjs --check` 在真树 exit 0，输出 `8 pass · 0 fail · 0 not-evaluated`；且 ANTIROLLBACK 的 detail 行按名写出**两个读数**——「指向 `packages/quay/src/report/` 的边 = 0 条」与「carrier SHAPE 来自语义叶子 `semantic/carrier-types.ts`」——不是只写一个 pass。
- [x] 负臂有牙齿：把旧 `../../report/report-snapshot.ts` 注入一份域模块副本后，`--check` 必须 exit 1 且理由**按名含该 specifier**；同轮未注入的真树仍 pass；撤回注入后整条 `--check` 回到 exit 0（两次读数都进 Evidence）。
- [x] 正臂有牙齿：删掉 `snapshot.ts` 对 `../carrier-types.ts` 的复用（或改成本地自造 carrier 形状）后，`--check` 必须 exit 1 且理由按名指向 carrier SHAPE 来源；撤回后 exit 0。
- [x] 谓词按路径不按字面：`snapshot.ts:98` 的 `from "../report-plan.ts"`（解析到 `packages/quay/src/semantic/report-plan.ts`）**不得**被判红，而 `../../report/report-snapshot.ts` **必须**被判红——两条读数同批贴进 Evidence；Evidence 里同时给出 `grep -rn 'from "\.\./\.\./report\|from "\.\./report\|/report/' packages/quay/src/semantic/domain-history/*.ts | grep -v '//'` 的今日结果（预期恰好 1 条，即 `../report-plan.ts`）。
- [x] 禁止边清单一项未减：`grep -n 'forbidden = \[' -A2 scripts/analysis/domain-history-snapshot.mjs` 仍含 report-service / report-model-call / model-host / plugin / experiments 五类；Evidence 贴新谓词与 `scripts/analysis/domain-history-runtime.mjs:595` 谓词的原文对照。
- [x] `node scripts/analysis/domain-history-runtime.mjs --check` exit 0，且 `bash scripts/test.sh packages/quay/test/directory-cycle.test.mjs` exit 0；Evidence 记 `{report, semantic/domain-history}` 不构成环的读数（守卫 SCC 读数 / `KNOWN_DIRECTORY_SCCS`）。
- [x] 逃逸通道关闭且被证明：`grep -c 'domain-history-snapshot.mjs --check' plugin/test/domain-history-snapshot.test.mjs` ≥ 1，`bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` exit 0；并有一次注入实验把**该测试文件**拽成非零、撤回后回绿——两次读数进 Evidence。
- [x] 硬规则 5b 扫描：`grep -rn 'report/report-snapshot' scripts/analysis/ packages/quay/test/ plugin/test/` 之后，凡仍然「要求该边存在」的命中数为 **0**（注释/历史说明不算）；须逐条看前 3 条命中原文并贴进 Evidence。

## Definition of Done

判定入口 `node scripts/analysis/domain-history-snapshot.mjs --check` 在**真树**上 exit 0，且这次绿是**带牙齿的绿**：同一交付里能拿出三个实测读数——①注入旧 report 边 ⇒ 该臂按名红；②撤掉语义叶子复用 ⇒ carrier SHAPE 正臂按名红；③两者撤回 ⇒ 8 pass。并且这条判据**从此会被复跑**：`bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` 实际执行了判据，且一次注入能把它拽红（不是只写在文档里）。

⛔ 不得以「删掉那条子断言」「把 `--check` 降为文件存在性」「改 AC 的 criterion/expect 文本」达成。⛔ 若两全必须改产品源码 `packages/quay/src/**` 的依赖方向，任务转 `needs-human` 并写明待裁定的那一句，不得自行扩大范围。

## Touches

- `scripts/analysis/domain-history-snapshot.mjs`
- `plugin/test/domain-history-snapshot.test.mjs`
- `tasks/gap-ac1102-antirollback-arm-demands-cycle-closing-report-edge.md`

## Evidence

立案时实测（2026-12-30，检出 `author` @ `dcc69e2a0`）：

- `node scripts/analysis/domain-history-snapshot.mjs --check` → `FAIL ANTIROLLBACK  LEGACY-OR-DIRECTION-BROKEN: snapshot.ts reaches the report layer through [] …`；汇总 `7 pass · 1 fail · 0 not-evaluated (exit 1)`。
- `node scripts/analysis/domain-history-runtime.mjs --check` → `23 pass · 0 fail · 0 not-evaluated (exit 0)`（其 DIRECTION 臂只看 4 个 seam，不含 `snapshot.ts`）。
- `grep -n 'from "' packages/quay/src/semantic/domain-history/snapshot.ts` → 唯一的 report-ish specifier 是 `:98 from "../report-plan.ts"`；无任何 `../../report/` 边。
- `git log --oneline -S'report/report-snapshot' -- packages/quay/src/semantic/domain-history/snapshot.ts` → `c0fe97f42`（删除该边，AC-1103）、`b87754141`（引入该边，AC-1102）。
- `grep -rln 'domain-history-snapshot.mjs' --include=*.mjs --include=*.ts --include=*.sh --include=*.yml .` → 只命中脚本自身（无测试/CI 复跑点）。

### 执行实测（2026-12-30，worktree `/home/yale/work/quay-worktrees/gap-ac1102-antirollback-arm-demands-cycle-closing-report-edge`，分支 `task/gap-ac1102-...`，已 merge develop）

- L_D directory-cycle: sccs=0 edges=621 known_directory_sccs=[]
- 实现：`scripts/analysis/domain-history-snapshot.mjs` 的 ANTIROLLBACK 臂改为「specifier 解析成真实路径 → 判是否落在 `packages/quay/src/report/` 目录内」（`resolveSpecifier` + `inReportLayer`，`path.relative` 判归属，非 `/report/` 文本），report 层边要求 **0**；新增正臂 `carrierShapeProblem()`（`snapshot.ts` 必须从 `semantic/carrier-types.ts` 取 `AuthorityCarrier`）；臂内自带三个注入控制；`forbidden = [...]` 五项原样保留。`plugin/test/domain-history-snapshot.test.mjs` 新增 F2 臂，真正 spawn 判据。

**[AC1]** `node scripts/analysis/domain-history-snapshot.mjs --check` → `8 pass · 0 fail · 0 not-evaluated (exit 0)`。ANTIROLLBACK detail 原文：
`legacy claims default/schema/snapshot/latest unchanged (snapshot snap:6e986f1… replays); 8 domain module(s), 37 import edge(s) read positionally; reading ① edges into packages/quay/src/report/ = 0 (resolved by path, not by "/report/" text: ../report-plan.ts → packages/quay/src/semantic/report-plan.ts is NOT a report-layer edge); reading ② carrier SHAPE source = packages/quay/src/semantic/carrier-types.ts (snapshot.ts takes "{ AuthorityCarrier, CarrierTaskFields }"); injected controls named: ../../report/report-snapshot.ts → report edge, ../carrier-typos.ts → unreadable, local carrier shape → red`

**[AC2]** 注入一份域模块副本 `packages/quay/src/semantic/domain-history/zz-probe-report-edge.ts`（`snapshot.ts` 副本 + 首行 `import { readAuthorityCarrier } from "../../report/report-snapshot.ts";`）：
- 注入时 → `FAIL ANTIROLLBACK  LEGACY-OR-DIRECTION-BROKEN: the domain slice reaches packages/quay/src/report/ through ["zz-probe-report-edge.ts→../../report/report-snapshot.ts"] — 0 report-layer edge(s) is the invariant (report → semantic/domain-history is one-way)`；汇总 `7 pass · 1 fail · 0 not-evaluated (exit 1)`。
- 同轮未注入的真树（撤回后）→ `8 pass · 0 fail · 0 not-evaluated (exit 0)`；`git status --short` 仅剩实现两文件，探针副本已删。

**[AC3]** 把 `snapshot.ts:104` 的 `import type { AuthorityCarrier, CarrierTaskFields } from "../carrier-types.ts";` 替换为本地自造 `type AuthorityCarrier = Record<string, unknown>; type CarrierTaskFields = Record<string, unknown>;`：
- → `FAIL ANTIROLLBACK  LEGACY-OR-DIRECTION-BROKEN: snapshot.ts does not source the carrier SHAPE from the semantic leaf packages/quay/src/semantic/carrier-types.ts (edges: []) — a locally fabricated carrier shape must not pass as reuse`；`7 pass · 1 fail (exit 1)`。
- `git checkout -- …/snapshot.ts` 撤回 → `8 pass · 0 fail · 0 not-evaluated (exit 0)`。
- 注：被替换行上方的注释仍写着 `semantic/carrier-types.ts` 字样，判据未把它读成边（位置判定）。

**[AC4]** 路径 vs 字面，两条读数同一轮：
- `../report-plan.ts` → `resolved=packages/quay/src/semantic/report-plan.ts`，`reportLayer=false`（判据 JSON 的 `pathNotSubstring` 字段即此读数）。
- `../../report/report-snapshot.ts` → `reportLayer=true`（AC2 的 FAIL 行按名列出）。
- AC 指定的 grep 原文与输出：`grep -rn 'from "\.\./\.\./report\|from "\.\./report\|/report/' packages/quay/src/semantic/domain-history/*.ts | grep -v '//'` → 恰好 1 条：`packages/quay/src/semantic/domain-history/snapshot.ts:98:} from "../report-plan.ts";`（count=1）。

**[AC5]** `grep -n 'forbidden = \[' -A2 scripts/analysis/domain-history-snapshot.mjs` →
`793:  const forbidden = [/^\.\.\/\.\.\/report\/report-service/, /^\.\.\/\.\.\/report\/report-model-call/, /report-model-host/, /^\.\.\/\.\.\/\.\.\/plugin\//, /^\.\.\/\.\.\/\.\.\/experiments\//];`
五项（report-service / report-model-call / report-model-host / plugin / experiments）一项未减。谓词原文对照：
- 新（`domain-history-snapshot.mjs:711,722-725`）：`const REPORT_LAYER_DIR = path.join(ROOT, "packages", "quay", "src", "report");` + `const inReportLayer = (resolved) => { const rel = path.relative(REPORT_LAYER_REAL, resolved); return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel); };`（先 `resolveSpecifier` 解析 specifier）。
- 兄弟（`domain-history-runtime.mjs:595`）：`if (/\/report\/|\.\.\/report/.test(spec)) problems.push(...)`（文本判定；其 `seams` 不含 `snapshot.ts`，故本次回归不可见）。

**[AC6]** `node scripts/analysis/domain-history-runtime.mjs --check` → `23 pass · 0 fail · 0 not-evaluated (exit 0)`。`bash scripts/test.sh packages/quay/test/directory-cycle.test.mjs` → `13 pass · 0 fail (exit 0)`。守卫实读（`analyzeDirectoryCycles(REPO_ROOT)`）：`{evaluated:true, instrumentFailure:false, edges:621, sccCount:0, sccs:[], KNOWN_DIRECTORY_SCCS:[], unknown:[], isReportDomainHistoryScc:false}` ⇒ `{report, semantic/domain-history}` **不构成环**。

**[AC7]** `grep -c 'domain-history-snapshot.mjs --check' plugin/test/domain-history-snapshot.test.mjs` → `2`。`bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` → `21 pass · 0 fail (exit 0)`（含新增 F2）。注入实验（同一 `zz-probe-report-edge.ts` 副本在场时）：`node --test plugin/test/domain-history-snapshot.test.mjs` → `TEST EXIT=1`，唯一红项为 `✖ F2 the AC-1102 criterion is re-run here: --check exits 0 with both dependency-direction readings`；删掉副本后 → `21 pass · 0 fail`，`TEST EXIT=0`。

**[AC8]** `grep -rn 'report/report-snapshot' scripts/analysis/ packages/quay/test/ plugin/test/` → 24 条命中。前 3 条原文：
1. `scripts/analysis/domain-history-runtime.mjs:1108:  const rs = await load("packages/quay/src/report/report-snapshot.ts");`
2. `scripts/analysis/domain-history-snapshot.mjs:47://               restatement of the tree: the old \`../../report/report-snapshot.ts\` edge must be`
3. `scripts/analysis/domain-history-snapshot.mjs:115:  carrierModule = await load("packages/quay/src/report/report-snapshot.ts");`
逐条分类：其余命中全部是「测试/判据 import report 层的 carrier 模块本身」或注释；唯一涉及 domain 模块边的代码命中是 `domain-history-snapshot.mjs:825: const OLD_REPORT_EDGE = "../../report/report-snapshot.ts";`，它是**注入控制常量**，要求谓词在该边出现时**按名判红**——与「要求该边存在」相反。**「要求该边存在」的命中数 = 0**；旧文本（`the ONE permitted edge is the carrier reader`）已无残留（`grep -rn 'ONE permitted edge' scripts/analysis/ plugin/test/domain-history-snapshot.test.mjs` 零命中）。

**收尾读数**：merge develop 后 `--verify-run`（scoped 门 `scripts/test.sh --for-task … --allow-thin`）→ `exitCode=0, classification:"green", mustFix:[], wallMs:55086`；`anti-drift-touches-check.ts` → `ANTI-DRIFT OK: 2 actual file(s), all within declared Touches (3 glob(s))`；`registry-bare-filename-scan.ts --check` → `PASS: … none in dead set (after=15)`（exit 0）。