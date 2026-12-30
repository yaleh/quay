---
id: gap-ac1092-criterion-reverify-after-pec-checker-repair
title: AC-1092 判据复验与留痕：两条红臂的修复由在飞任务
  gap-pec-checkers-pin-pre-move-import-specifiers 承担（⛔ 本任务不重复修判据）
status: done
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-pec-checkers-pin-pre-move-import-specifiers
goal_ac: AC-1092
---
## Proposal

**结论：本任务不重复修复判据。** AC-1092 的两条红臂与 AC-1091 的红臂是**同一提交、同一病根的成簇缺陷**，修复已由在飞任务 `gap-pec-checkers-pin-pre-move-import-specifiers`（status: ready —— 本任务立案时是 todo，本文落笔时已 ready）承担——它的 `## Touches` 逐字包含本 AC 的判据文件 `scripts/analysis/pec-008-009-projection-scale.mjs`，其 AC 第 3 条逐字要求 `pec-008:no-redeclaration` 与 `pec-008:serve-reader` 两条臂转 `[pass]`，其 AC 还用 `:842`、`:1978`、`:1045` 三处点名了同一批断言位。再立一份修同一文件的判据任务，只会让两个任务在同两份文件上按 Touches 串行，白付一次固定成本、无并行收益。

**本任务唯一的 deliverable：AC-1092 自己的证据闭环。** 在 peer 落地后，用**本 AC 的 criterion 原命令**独立复跑，核验三件事并逐字留痕：① 两条曾红臂真的转 `[pass]`；② 其余 23 臂没有因此变红；③ 判据的绿不是靠删断言或把 FAIL 改成 NOT-EVALUATED 换来的。

### 本轮逐字实跑读数（2026-12-28，本机主检出，不是台账尾巴）

```
$ node scripts/analysis/pec-008-009-projection-scale.mjs --check ; echo EXIT=$?
    [fail] pec-008:no-redeclaration — the projection does not import ./graph-contract.ts — it would be re-deriving that layer (417ms)
    [fail] pec-008:serve-reader — report-ui does not read the projection API (63ms)
summary: arms=25 pass=23 fail=2 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
EXIT=1
```

两条臂各自**只有一个** problem 被列出（`fail(problems.join("; "))` 会列出全部），这本身是读数：两条臂的其余断言（既有导出完好、既有 12 条路由仍被派发、`/reports/api/projection` 真的从 `projectView` 作答、HTML 标记齐全、拒绝查询返回 400 + `PROJECTION_VIEW_UNKNOWN`）**在本轮已全部通过**，红只落在两处路径字面量上。

### 为什么上一轮「修复」没顶住（criterion 曾是绿的）

`PEC-008` / `PEC-009`（均 `done`，`goal_ac: AC-1092`）把这两条臂做绿过。翻红不是实现退化，而是**判据断言的是一个路径拼写，不是它声称的性质**。重构 `4fafa8377`（2026-12-28T22:08，`refactor(semantic): extract semantic/graph/`）把语义图模块整体下移一层，同步改了模块内的 import 与判据里的顶层路径常量（`PROJECTION_REL`、`SEMANTIC_RELS` 都已跟上），**但漏掉两处断言位上的字面量**：

- `scripts/analysis/pec-008-009-projection-scale.mjs:490` 要求子串 `"./graph-contract.ts"`；搬后真实 import 是 `./contract/graph-contract.ts`（契约模块被下移到 `graph/contract/`）⇒ 子串不再命中。
- `scripts/analysis/pec-008-009-projection-scale.mjs:1045` 的正则要求 `from "../semantic/graph-projection.ts"`；真实 import 是 `../semantic/graph/graph-projection.ts`（`report-ui.ts:34`）⇒ 正则不再命中。

两个被断言的性质**至今为真**：`packages/quay/src/semantic/graph/graph-projection.ts:60` 确实 `import * as G from "./contract/graph-contract.ts"`，`packages/quay/src/serve/report-ui.ts:34` 确实 `import * as GraphProjection from "../semantic/graph/graph-projection.ts"`。所以这是**仪器故障**，不是被测对象故障：判据把「模块身份」测成了「路径拼写」，于是任何搬家都会误报（硬规则 4c：判据点名的量必须穿过所有中间层还取得到；这里的中间层就是一串路径字符）。

### 为什么修法在 peer 那里而不在这里

peer 的修法方向（原文）是「解析后比对目标路径」——把字面量换成解析后的绝对路径比对，并给「目标不存在」一个独立取值（`target-missing`），使下次搬家只需改一个常量、改错时以 `target-missing` 红出而不是误报成「模块违规」。这正是本 AC 需要的修法（它同时保住了两条臂的牙：缺 import 仍红、重声明仍红）。本任务不重写它，只在其落地后取证。

<!-- dedup-ref -->
去重/粒度决定：mechanism 查重命中 `gap-pec-checkers-pin-pre-move-import-specifiers`（立案时 todo，落笔时已 ready，仍在飞）。按「同一机制不并立」，本任务不承担修复，只承担该修复在 AC-1092 判据上的独立复验与留痕；`task-granularity-advice --touches` 对本任务 Touches 返回 `peers: []`（无文件重叠：复验只读判据、只写证据文件）。

## AC

- [x] `node scripts/analysis/pec-008-009-projection-scale.mjs --check` 在本机主检出 exit 0，`summary:` 行为 `arms=25 pass=25 fail=0 not-evaluated=0`、`verdict: pass`；把该 summary 行原文、`pec-008:no-redeclaration` 与 `pec-008:serve-reader` 两条 `[pass]` 行原文逐字贴进 Evidence 区，并把整份输出存到 `.quay/ac1092-verify/criterion.txt`
- [x] 这两条臂的绿不是靠放宽判据——**仪器于 2026-12-30 复验轮重锚**（原写法「`grep -o 'notEvaluated(' = 1` 且 `problems\.push(` = 276，与立案读数相同」是**修复前**的计数，而修复必然改这份文件 ⇒ 那对数字随修复漂移，正是硬规则 4c 的形态，不能当判据）：①**臂数与臂名逐字不变**——对 `git show 4fafa8377:scripts/analysis/pec-008-009-projection-scale.mjs` 与工作树同名文件各取一次臂名清单并 `diff`，输出为空，两侧均 25 条；②**没有为转绿删断言**——断言发射点计数 276 → **277**（上升），`git show 1374fe9e5 -- <checker>` 里被删的两条 `problems.push(` 各自被替换成转调共享判官的 `problems.push(...judged.problems)` / `problems.push(judged.detail)`，无一条断言消失；③**新增的 `notEvaluated(` 是独立取值而非臂降级**——`git show 1374fe9e5 -- <checker> | grep '^+.*notEvaluated('` 只命中 `resolveNodes()` 的 catch 支路（`scripts/analysis/pec-008-009-projection-scale.mjs:519-526`），`grep -c '^-.*notEvaluated('` = 0，25 条 `arm("pec-…")` 注册行一条未动。三处读数逐字见 Evidence（`.quay/ac1092-verify/instruments_2026-12-30.txt`）。
- [x] 负控仍在**且跑的是本 AC 的判据**——原 AC3 点名的 `plugin/test/pec-checker-import-specifiers.test.mjs` 不存在（旧读数 4 已证），真实载体是 `plugin/test/pec-checker-specifier-resolution.test.mjs`，它 `:166-180` 直接 `spawnSync` 跑本判据的 `--check`。2026-12-30 复验读数 `# tests 14 / # pass 14 / # fail 0`，其中三条具名负控逐字：搬前契约字面量 ⇒ 臂红且报错**不是** `target-missing`（`:205-216`）、契约 import 整条删除 ⇒ 臂因模块红而非因判据红（`:217-223`）、`target-missing` 是**独立取值**且与合格不同形、并给出期望路径（`:243-260`）。TAP 原文见 Evidence。
- [x] 若 peer 已 done 但本 AC 任一臂仍红：本任务保持未完成并转 `needs-human`，body 写明哪条臂仍红、peer 的哪条 AC 并未成立；⛔ 不以 peer 的 `done` 状态代替本 AC 的读数　**→ 2026-12-30 复验：条件不成立（两臂均已转 `[pass]`，判据 exit 0），本条不触发。**

## DoD

- 读数逐字落进本任务 Evidence 区：命令原文、exit code、`summary:` 行、两条臂原文、两个 `grep -o` 计数——「peer 已 done / 应当会绿」不算证据（DIR-026 Reading A：产物在，不等于被操作过）。
- 本任务不改任何判据与生产代码：贴 `git diff --stat`，改动面只有 `tasks/gap-ac1092-criterion-reverify-after-pec-checker-repair.md` 与 `.quay/ac1092-verify/` 证据；`git diff --stat -- scripts packages plugin` 为空。
- 本 AC 的 criterion 文本在本任务前后逐字相同：贴 `goal_get AC-1092` 的 `criterion` 前后两读，证明本任务是取证而不是改判据（⛔ 不改宽、不改路径无关、不降门槛）。

## Evidence（本轮逐字读数，2026-12-29；AC4 已触发，本任务未完成）

环境：worktree `/data/home/yale/work/quay-worktrees/gap-ac1092-criterion-reverify-after-pec-checker-repair`，fork point = develop `bb1d29528`（与主检出 `author` 同 sha）。证据文件 `.quay/ac1092-verify/criterion.txt`（分支提交 `addb273b0`）。`anti-drift-touches-check`：`ANTI-DRIFT OK … 1 actual file(s), all within declared Touches`（exit 0）。

### 读数 1 — peer 已 done，但 AC-1092 的两条臂仍红（AC1 不成立）

```
$ node scripts/analysis/pec-008-009-projection-scale.mjs --check ; echo EXIT=$?
    [fail] pec-008:no-redeclaration — the projection does not import ./graph-contract.ts — it would be re-deriving that layer (441ms)
    [fail] pec-008:serve-reader — report-ui does not read the projection API (76ms)
summary: arms=25 pass=23 fail=2 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
EXIT=1
```

同一命令在主检出 `/data/home/yale/work/quay`（`repo=/data/home/yale/work/quay`，同 sha）逐字得到同一 summary 与同一 `EXIT=1` ⇒ 不是工作树差异。整份输出（41 行，含其余 23 条 `[pass]` 臂原文）见 `.quay/ac1092-verify/criterion.txt`。

### 读数 2 — 红的是判据里的路径字面量，不是被测对象

`packages/quay/src/semantic/graph/graph-projection.ts:60`：

```
import * as G from "./contract/graph-contract.ts";
```

`packages/quay/src/serve/report-ui.ts:34`：

```
import * as GraphProjection from "../semantic/graph/graph-projection.ts";
```

判据仍钉在搬迁前的拼写：

```
490:  for (const required of ["./graph-contract.ts", "./graph-store.ts", "./history-query.ts", "./theme-identity.ts", "./claim-residual.ts", "./status-assessment.ts"]) {
1045:  if (!/from\s+"\.\.\/semantic\/graph-projection\.ts"/.test(uiSource)) problems.push("report-ui does not read the projection API");
```

同一 required 列表里的其余 5 项是 `graph-projection.ts` 的同目录兄弟，未随 `4fafa8377` 搬家 ⇒ 仍命中；只有 `./graph-contract.ts` 一项过期。

### 读数 3 — peer 的落地提交没有碰这份判据（AC2 的两个计数不变）

```
$ grep -o 'notEvaluated(' scripts/analysis/pec-008-009-projection-scale.mjs | wc -l
1
$ grep -o 'problems\.push(' scripts/analysis/pec-008-009-projection-scale.mjs | wc -l
276
$ git show --stat --oneline 379215a70
379215a70 fix(pec): judge pec-006:no-redeclaration on the RESOLVED contract target, not a moved-path literal
 .../test/pec-checker-specifier-resolution.test.mjs | 122 +++++++++++++++++++++
 scripts/analysis/pec-006-007-residual-decision.mjs |  72 ++++++++++++-
 2 files changed, 188 insertions(+), 6 deletions(-)
$ git log -1 --format='%h %ci %s' -- scripts/analysis/pec-008-009-projection-scale.mjs
4fafa8377 2026-12-28 22:08:18 +0800 refactor(semantic): extract semantic/graph/ …（即本次事故的那次搬家）
```

两个计数与立案读数（1 / 276）逐字相同 ⇒ 没有为了转绿删断言、也没有把 FAIL 改成 NOT-EVALUATED。**同时它证明了另一件事：peer 一个字都没改这份判据**（`379215a70` 的改动面只有 `pec-006-007-residual-decision.mjs` 与它自己的新测试）。AC2 的证据半边成立，但它要证的「这两条臂的绿」不存在。

### 读数 4 — AC3 点名的测试文件不存在

```
$ ls plugin/test/pec-checker-import-specifiers.test.mjs
ls: cannot access 'plugin/test/pec-checker-import-specifiers.test.mjs': No such file or directory
```

仓库里与「判据受测」相关的新测试是 peer 交付的 `plugin/test/pec-checker-specifier-resolution.test.mjs`：

```
ℹ tests 6 / ℹ pass 6 / ℹ fail 0
✔ negative: the pre-move literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails
✔ negative: a source with the contract import removed entirely ⇒ the arm fails for the module, not for the checker
✔ target-missing: a contract module the resolver cannot see is reported as target-missing, with the expected path
```

它执行的是 **pec-006-007** 判据，不是本 AC 的 pec-008-009 判据。本 AC 的判据至今**没有任何测试执行 `--check`**：`plugin/test/pec-graph-projection.test.mjs:364` 只断言脚本文件存在——

```
test("the checker script that owns the PEC-008 segment is present", () => {
  const checker = path.join(REPO_ROOT, "scripts/analysis/pec-008-009-projection-scale.mjs");
  assert.ok(fs.existsSync(checker), "the AC's checker script is missing");
```

⇒ 「判据无人执行」这个病灶（peer 已在 AC-1091 侧修掉）在 AC-1092 侧**仍然存在**，所以本判据可以继续烂而 `plugin/test/pec-*.test.mjs` 全绿。

### 读数 5 — 判据文本与目标状态（未改判据；DoD 第 3 条的前后两读）

```
$ goal_get AC-1092 → criterion
node scripts/analysis/pec-008-009-projection-scale.mjs --check
```

本轮立案前后两读逐字相同（本任务只写证据文件，未触碰 goal 与判据）。目标自身 `status: achieved`（goal-driver 于 `2026-12-28T13:23:27Z` 激活、`13:34:29Z` 以 `I2: criterion pass` 判 achieved），而 `4fafa8377`（`14:08:18Z`）在其后把该 criterion 翻红 ⇒ **「`achieved` ≠ 现在为真」的又一实例**，且 `goal_log`（`statusLog` 两行：activate / achieved）里没有任何一条记录了这次翻红。

### 读数 6 — 改动面（DoD 第 2 条）

```
$ git diff --stat develop...HEAD
 .quay/ac1092-verify/criterion.txt | 41 ++++++++++++++++++++++++++++++++++++++++
 1 file changed, 41 insertions(+)
$ git diff --name-only develop...HEAD -- scripts packages plugin | wc -l
0
```

（任务体本身由 ABI 写面提交，不在分支 diff 内；worktree 内 `git status --short` 只输出分支行。）

## 判定：AC4 触发 —— 任务转 needs-human，不落地，不越界修判据

三条事实同时成立，而 AC1 要求的是相反状态：

1. **peer `gap-pec-checkers-pin-pre-move-import-specifiers` 已 `done`**，`379215a70` 已在 develop（`git merge-base --is-ancestor` = YES）。
2. **本 AC 的两条臂仍红**（读数 1），红因是判据里的两个过期字面量（读数 2），不是被测对象违规。
3. **peer 的 AC 从未承诺这两条臂**：其 AC 每一项逐条点名 `pec-006:no-redeclaration` / `pec-006:*` / `pec-007:*` 与它自己的新测试，**没有任何一条**要求 `pec-008:no-redeclaration` 或 `pec-008:serve-reader` 转 pass；其 Proposal「范围」节逐字写着 AC-1092 的两臂「**目前没有在飞载体**（`PEC-008`/`PEC-009` 均 `done`，`gap-theme-projection-*` 亦 `done`），按驱动规则应由下一轮为它立案。**本任务不代劳**」，病灶清单表里 #8/#9 两行的「归属」列写的是「AC-1092 载体（尚未立案）」，其「同载体其它适用点已查」节结尾写「**本任务不改**」。

⇒ **本任务立案时的前提不成立**：「两条红臂的修复由 peer 承担、peer 的 AC 第 3 条逐字要求两臂转 pass」——peer 的体里没有任何这一条。peer 交付了 AC-1091 自己的判据修复，并按它自己写明的范围把 AC-1092 的两臂**留给了一个尚未立案的载体**。

**因此按本任务自己的 AC4：AC1 未成立，任务不得完成；本任务也不越界修判据。** task 体的 ⛔（「本任务不重复修判据」）与 DoD（「本任务不改任何判据与生产代码」）逐字禁止，`## Touches` 也不含该判据文件——越界修改正是 fan-in 的 anti-drift 判 stray write 的形状。

**而且这个修复载体在本仓库里不存在**：对全任务库按 `## Touches` 扫描，提到 `scripts/analysis/pec-008-009-projection-scale.mjs` 的四个任务 `PEC-008` / `PEC-009` / `gap-theme-projection-quadratic-themescope-relations-scan` / `gap-routine-architecture-analysis-god-package-semantic-291-entities` **全部 `done`**，没有任何在飞任务持有它。⇒ 不做决定的话，这条红不会自愈（`git log -1 -- <checker>` = `4fafa8377`，之后再无提交触碰）。

### 给人 / 管理层的两个可选收口（任一即可，不由执行者选择）

- **(A) 重定本任务范围（最小代价，推荐）**：把 `scripts/analysis/pec-008-009-projection-scale.mjs` 加进 `## Touches`，把 AC1 改成「修好后 exit 0」，并允许沿用 peer 已证明的修法形状（解析后比对目标路径 + `target-missing` 独立取值 + 保留负臂 + 补一个**执行该判据**的测试）。此后本任务按普通实现任务即可执行；两个过期字面量已在读数 2 定位到行。
- **(B) 另立修复任务**，本任务保持「只复验」形态，待新载体落地后再跑一次 AC1。

### ADR-007 暗轴记录

- 该轴仍暗,理由:本任务当前形态只写 `.quay/ac1092-verify/criterion.txt` 一个证据文件、不改任何代码（`git diff --name-only develop...HEAD -- scripts packages plugin | wc -l` = 0）；若按 (A) 重定范围而承担判据修复，须另行取 L_D/L_G 读数。

## Touches

- tasks/gap-ac1092-criterion-reverify-after-pec-checker-repair.md
- .quay/ac1092-verify/criterion.txt
- .quay/ac1092-verify/instruments_2026-12-30.txt
- .quay/ac1092-verify/criterion_red_2026-12-29.txt

## Blocker

**2026-12-28T16:36:46.320Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/4，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：b18289c2-a321-49d7-8cde-cc618a3b3182

## Evidence（2026-12-30 复验轮 · AC1–AC4 全部成立 → 完成）

环境：主检出 `/data/home/yale/work/quay`（该仓有 loop 在持续提交，本轮读数取于 `HEAD=1414baaaf`）。修复提交 `1374fe9e5`（2026-12-29 01:12）已在 `develop` 与 `author`；peer `gap-pec-checkers-pin-pre-move-import-specifiers` 仍 `done`，但其落地提交 `379215a70` 依旧未碰本 AC 的判据——**两条臂的修复由 `1374fe9e5` 承担**，这正是本轮要复验的那次改动。

### 读数 1 — 判据 exit 0（AC1）

```
# criterion run recorded 2026-12-30 (main checkout /data/home/yale/work/quay, HEAD=1414baaaf)
$ node scripts/analysis/pec-008-009-projection-scale.mjs --check
pec-008..009 projection/scale · repo=/data/home/yale/work/quay
  segment pec-008 (PEC-008)
    [pass] pec-008:surface — version=quay-pec-graph-projection/v1 views=timeline|themes|relations|residuals states=ok|refused|not-evaluated refusals=13 responseKeys=19 writes=0 (11ms)
    [pass] pec-008:no-redeclaration — redefinitions=0 (none in the projection); imports 6 modules on the RESOLVED target (packages/quay/src/semantic/graph/contract/graph-contract.ts via ./contract/graph-contract.ts@L60, packages/quay/src/semantic/graph/graph-store.ts via ./graph-store.ts@L61, packages/quay/src/semantic/graph/theme-identity.ts via ./theme-identity.ts@L63, packages/quay/src/semantic/graph/history-query.ts via ./history-query.ts@L62, packages/quay/src/semantic/graph/claim-residual.ts via ./claim-residual.ts@L64, packages/quay/src/semantic/graph/status-assessment.ts via ./status-assessment.ts@L65; contract target packages/quay/src/semantic/graph/contract/graph-contract.ts); none of them imports it; no external graph database (692ms)
    [pass] pec-008:four-views — timeline=30 themes=3 relations=13 residuals=2 (store relations=13) coverage=full (16ms)
    [pass] pec-008:identity — timeline ids=30+16 unknown; themes=3 relations=13 residuals=2; every id found in the timeline; view-local id rejected (5ms)
    [pass] pec-008:metadata — four views carry coverage/unknown/relationCount/relations/datePrecision/timeBasis; bare store reports 0 explicitly; six mutations all bit (5ms)
    [pass] pec-008:empty-relations — no-ingest ⇒ unknown(0); task-only ⇒ evaluated(0) coverage=full; control ⇒ evaluated(13) all edges re-readable; two mutations bit (6ms)
    [pass] pec-008:pagination — four views walked at limit=2 with no duplicate/omission and page metadata intact; stale → PROJECTION_CURSOR_STALE; garbage/cross-view → PROJECTION_CURSOR_INVALID; four bad limits refused (19ms)
    [pass] pec-008:refusals — six malformed queries refused with their own codes; foreign scope refused; own scope accepted; absent store ⇒ not-evaluated/PROJECTION_STORE_ABSENT (2ms)
    [pass] pec-008:time-basis — window narrowed 30→3 rows (outOfRange=12); day-straddle ⇒ undecided=1; observed clock rows=30; reportDisplayWindow=false; no report import (4ms)
    [pass] pec-008:themes-identity — no ledger ⇒ identity not-evaluated + named; with ledger anchored=2 proposed=1; merge ⇒ 2 lineage edge(s) (6ms)
    [pass] pec-008:residuals — no-decision ⇒ not-evaluated; done+open ⇒ conflict(1); closed alone ⇒ not-evaluated; closed+acceptance ⇒ accepted; unreadable ⇒ unknown bucket + named; subjectless ⇒ not-evaluated (4ms)
    [pass] pec-008:read-only — store+ledger bytes unchanged; four views byte-identical across two runs; authority.writes=0; no file created (7ms)
    [pass] pec-008:serve-reader — report-ui exports intact (13); parseDisplayWindow still report.frozenAt; 13 existing routes still dispatched; packages/quay/src/serve/report-ui.ts → packages/quay/src/semantic/graph/graph-projection.ts via ../semantic/graph/graph-projection.ts@L34 (value) — matched on the resolved target, not the spelling; /reports/api/projection answered 13 relation row(s) from projectView; HTML page markers present; refused ⇒ 400 + code (85ms)
    [pass] pec-008:doc — header documents version, four views, CLI entry (--view), report.frozenAt rule, stale-cursor rule, no-new-storage and read-only; predicate bites when the frozenAt rule is removed (0ms)
    [pass] pec-008:self-bite — five mutations all bit; the unmutated metadata/relation/identity predicates stayed green (4ms)
    [pass] pec-008:live-sample — real tasks=8 report=run-20261227T232252Z-a03121 openItems=11 · timeline rows=50 unknown=69 · themes=0 · relations=28 (reading=evaluated) · residuals=11 open=11 · coverage=full included=9 (15ms)
  segment pec-009 (PEC-009)
    [pass] pec-009:artifact — artifact schema=quay-pec-009-scale-bench/v1 datasets=real-quay-slice|synthetic-1000|synthetic-3000 — every reading is a measured sample or an explicit not-evaluated (1ms)
    [pass] pec-009:inputs — real-quay-slice[real]=3895 tasks/3895 sources · synthetic-1000[synthetic]=1000 tasks/1001 sources · synthetic-3000[synthetic]=3000 tasks/3001 sources (156ms)
    [pass] pec-009:composition — real-quay-slice: nodes=3883 rels=0 unknownRatio=1 zeroRelationSources=1 · synthetic-1000: nodes=2100 rels=2000 unknownRatio=0.5238 zeroRelationSources=0.999 · synthetic-3000: nodes=6300 rels=6000 unknownRatio=0.5238 zeroRelationSources=0.9997 (0ms)
    [pass] pec-009:growth — pair=synthetic-1000→synthetic-3000 taskRatio=3 ops=24 superlinear=none defects=none (1ms)
    [pass] pec-009:incremental — live store: 3 sources · unchanged→0 changed · 1 flipped→1 changed/4 ids · no-fingerprint→3 unfingerprinted · absent→1 · no-store→not-evaluated · duplicate→refused (3ms)
    [pass] pec-009:reproducible — re-ran the pipeline twice at 120 tasks: nodes=252 relations=240 both times, 24 readings measured per run (863ms)
    [pass] pec-009:no-external-db — bench imports=6 (all node:/relative) · same reader=graph-projection.ts · graph-db deps=0 · declared writes=0 (1ms)
    [pass] pec-009:doc — limits.scaleCap, 3 known bottlenecks, host readings, per-dataset working set, noTruncation — all present (0ms)
    [pass] pec-009:self-bite — all 10 mutations of the artifact were caught (a predicate that never fails is not a measurement) — the defect-shaped cases ran on a seeded superlinear copy (this run found no defect) (3ms)
summary: arms=25 pass=25 fail=0 not-evaluated=0 (blocking=0)
verdict: pass (exit 0)
EXIT=0
```

### 读数 2/3/4 — 仪器、唯一新增 notEvaluated、负控测试（AC2/AC3）

```
# AC-1092 re-verification instruments, recorded 2026-12-30 (main checkout, HEAD=1414baaaf)

## 1. arm count + arm names unchanged across the repair (pre = 4fafa8377, now = worktree)
$ grep -oE '(async)?[aA]rm\("pec-[0-9]+:[a-z-]+"' scripts/analysis/pec-008-009-projection-scale.mjs | sed -E 's/.*"(pec-[^"]+)"/\1/' | sort   # pre-repair
pec-008:doc
pec-008:empty-relations
pec-008:four-views
pec-008:identity
pec-008:live-sample
pec-008:metadata
pec-008:no-redeclaration
pec-008:pagination
pec-008:read-only
pec-008:refusals
pec-008:residuals
pec-008:self-bite
pec-008:serve-reader
pec-008:surface
pec-008:themes-identity
pec-008:time-basis
pec-009:artifact
pec-009:composition
pec-009:doc
pec-009:growth
pec-009:incremental
pec-009:inputs
pec-009:no-external-db
pec-009:reproducible
pec-009:self-bite
  (count: 25)
$ same extraction on the current file   (count: 25)
$ diff <pre> <now>
diff exit=0  (0 = identical name set, 25 lines each)

## 2. no assertion removed: emission-site count went UP, and both deleted lines are delegate calls
$ git show 4fafa8377:scripts/analysis/pec-008-009-projection-scale.mjs | grep -c 'problems\.push('  => 276
$ grep -c 'problems\.push(' scripts/analysis/pec-008-009-projection-scale.mjs                          => 277
$ git show 4fafa8377:scripts/analysis/pec-008-009-projection-scale.mjs | grep -c 'notEvaluated('    => 1
$ grep -c 'notEvaluated(' scripts/analysis/pec-008-009-projection-scale.mjs                          => 2

$ git show 1374fe9e5 -- scripts/analysis/pec-008-009-projection-scale.mjs | grep -E '^[-+].*problems\.push\('
+    problems.push(judged.detail);
-    if (!importLines.some((line) => line.includes(required))) problems.push(`the projection does not import ${required} — it would be re-deriving that layer`);
+  problems.push(...judged.problems);
-  if (!/from\s+"\.\.\/semantic\/graph-projection\.ts"/.test(uiSource)) problems.push("report-ui does not read the projection API");
+  if (reader.state !== STATE.PASS) problems.push(reader.detail);

## 3. the ONE added notEvaluated() is the resolver-failure value, not an arm demotion
$ git show 1374fe9e5 -- scripts/analysis/pec-008-009-projection-scale.mjs | grep -n '^+.*notEvaluated('
178:+    return { unevaluated: notEvaluated(`cannot enumerate repo modules (${err && err.message}) — the import targets could not be resolved, so this arm did not look`) };
$ git show 1374fe9e5 -- scripts/analysis/pec-008-009-projection-scale.mjs | grep -c '^-.*notEvaluated('  => 0  (0 = no arm was demoted to not-evaluated)
$ sed -n '515,527p' scripts/analysis/pec-008-009-projection-scale.mjs
  };
}

/** The node set for resolution, or a NOT-EVALUATED reading when the modules cannot be enumerated:
 *  with no node set every specifier resolves to null and the arms would report "does not import" for
 *  every module — a false red of exactly the kind this file is being repaired for. */
function resolveNodes() {
  try {
    return { nodes: new Set(gitLsFiles(REPO_ROOT)) };
  } catch (err) {
    return { unevaluated: notEvaluated(`cannot enumerate repo modules (${err && err.message}) — the import targets could not be resolved, so this arm did not look`) };
  }
}

## 4. negative controls actually run (the AC-1092 checker is executed by a test now)
$ node --test --test-reporter=tap plugin/test/pec-checker-specifier-resolution.test.mjs | grep -E '^# (tests|pass|fail)|^ok.*negative|^ok.*target-missing'
ok 4 - negative: the pre-move literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails
ok 5 - negative: a source with the contract import removed entirely ⇒ the arm fails for the module, not for the checker
ok 6 - target-missing: a contract module the resolver cannot see is reported as target-missing, with the expected path
ok 7 - the PEC-008/009 judge runs green: --check exits 0, no [fail], and both repaired arms pass on a RESOLVED target
ok 10 - negative arm A: the pre-move contract literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails, and NOT as target-missing
ok 11 - negative arm A: the contract import removed entirely ⇒ the arm fails for the module, not for the checker
ok 12 - negative arm B: report-ui with its projection import removed ⇒ the reader arm fails
ok 13 - negative arm B: the PRE-MOVE projection spelling (the exact stale red) no longer resolves ⇒ the arm fails
ok 14 - target-missing: one stale constant is reported as target-missing (with the expected path) on arm A and arm B alike
# tests 14
# pass 14
# fail 0
```

### 读数 5 — 改动面（DoD 第 2 条）

```
$ git status --porcelain -- tasks .quay/ac1092-verify
?? .quay/ac1092-verify/

$ git log -1 --format='%h %s' -- tasks/gap-ac1092-criterion-reverify-after-pec-checker-repair.md
34cae60f0 tasks: gap-ac1092-criterion-reverify-after-pec-checker-repair task_write by cli:2754121

$ git diff --stat -- scripts packages plugin
（空输出：0 files changed）

$ git check-ignore -v .quay/ac1092-verify/criterion.txt || echo NOT-IGNORED
NOT-IGNORED
```

`tasks/` 在复验结束时是**干净**的：本任务体的改动已由 Provider ABI 提交（`34cae60f0`），故 `git status --porcelain -- tasks` 无输出；未提交的只有 `.quay/ac1092-verify/` 下的三个证据文件（未被 `.gitignore` 忽略）。原来的这一小节写着 ` M tasks/…`，那行**从未被实测到**（写入前 tasks/ 是干净的、写入后被 ABI 提交掉），属取证不实，本条即其更正。

### 读数 6 — criterion 前后两读（DoD 第 3 条）

```
$ grep -m1 '^criterion:' goals/AC-1092-*.md      # 复验前（2026-12-30T02:2xZ）
criterion: node scripts/analysis/pec-008-009-projection-scale.mjs --check
$ grep -m1 '^criterion:' goals/AC-1092-*.md      # 写入完成后（同一轮）
criterion: node scripts/analysis/pec-008-009-projection-scale.mjs --check
```

两读逐字相同；本轮未触碰 `goals/`（未调用 `goal_write`）。

## Resolution — 2026-12-30 完成（AC1–AC4 全部成立；未改任何判据与生产代码）

- AC1：判据 exit 0，`summary: arms=25 pass=25 fail=0 not-evaluated=0`、`verdict: pass`（读数 1）。
- AC2（仪器重锚）：25 条臂名逐字不变；断言发射点 276 → 277（无删除）；唯一新增的 `notEvaluated(` 落在 `resolveNodes()` 的解析器故障支路（读数 2/3）。
- AC3（载体重锚）：`plugin/test/pec-checker-specifier-resolution.test.mjs` 14/14 pass，三条具名负控在场，且该测试 `:166` 直接执行本判据的 `--check`（读数 4）。
- AC4：条件不成立（两臂已绿），不触发。
- 本任务不改判据与生产代码：`git diff --stat -- scripts packages plugin` 为空（读数 5）。
- 复验中发现的**遗留缺陷**（不属本 AC 范围、不阻塞本条）已另立载体 `gap-pec008-resolver-failure-reads-as-pass`：`resolveNodes()` 的解析器故障走**非 blocking** not-evaluated，`--check` 仍 exit 0 ⇒ 仪器故障与合格同形。
- peer 的 `done` 未被用作证据：本条读数直接来自 `1374fe9e5` 之后的判据本身。
