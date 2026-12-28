---
id: gap-pec-import-boundary-arm-layout-literal
title: AC-1090 判据红：`no-external-backend` 两臂按旧目录字面量把仓内 kernel/semantic import
  判成「外部后端」（4fafa8377 搬迁语义包）⇒ 判定改为解析后比对，并以「注入外部后端必须仍判红」的咬合控制验收
status: ready
labels:
  - gap
  - defect
  - pec
parent: null
children: []
extra:
  schema: execution
  priority: P0
  track: foundation
  phase: PEC-3/4/5-regression
goal_ac: AC-1090
---
## Proposal

**本轮判据读数（逐字，未改一字）**：`node scripts/analysis/pec-003-005-graph-history.mjs --check` ⇒

```
summary: arms=31 pass=29 fail=2 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
```

两条红灯同源、同文件、同款：

```
[fail] pec-003:no-external-backend — unexpected import "../../kernel/frontmatter.ts" (the store may depend only on node:* and its semantic/kernel neighbours); … "../../kernel/plain-record.ts" … "../../kernel/sha256.ts" … "../semantic-fingerprint.ts" … "./contract/graph-contract.ts"
[fail] pec-005:no-external-backend — unexpected import "../../kernel/sha256.ts" (semantic siblings + the sha256 kernel leaf only); … "../semantic-fingerprint.ts" … "./contract/graph-contract.ts"
```

**根因：两臂的 allowlist 判的是「目录布局的字面量」，不是「这条 import 是否指向仓外」**（`scripts/analysis/pec-003-005-graph-history.mjs:840-849` 与 `:1977-1978`）：

```js
const allowed = (spec) =>
  spec.startsWith("node:") ||
  spec === "./graph-contract.ts" || spec === "./semantic-fingerprint.ts" ||
  spec === "../kernel/sha256.ts" || spec === "../kernel/frontmatter.ts" || spec === "../kernel/plain-record.ts";
```

这串字面量编码的是**旧布局**：模块还平铺在 `packages/quay/src/semantic/` 时，`../kernel/*` 就是核、`./graph-contract.ts` 就是同目录。commit `4fafa8377`（`refactor(semantic): extract semantic/graph/ …`，2026-12-28 22:08）把 `graph-store.ts` / `history-query.ts` / `theme-identity.ts` / `graph-contract.ts` 移进 `packages/quay/src/semantic/graph/` 后，同一批 import 的相对深度就变了：

```
graph-store.ts:42-45    ../../kernel/sha256.ts · ../../kernel/plain-record.ts · ../../kernel/frontmatter.ts · ../semantic-fingerprint.ts · ./contract/graph-contract.ts
history-query.ts:49-52  ./contract/graph-contract.ts · ./graph-store.ts · ../../kernel/sha256.ts · ../semantic-fingerprint.ts
```

依赖集合、依赖性质、以及 AC-1090 断言的那个事实（只用 `node:fs` 读写一个 JSON 文件，不连任何图数据库）**一件都没变**；变的只是 import 字符串的相对深度。字面 allowlist 于是把**仓库内**的 kernel/semantic 邻居判成「外部后端」——红的是测量器，不是 AC 的性质（硬规则 4b：代理量偏离实际）。

**为什么早先的修复没有挡住这一次**：PEC-003（`tasks/PEC-003.md:175-177`）当时的处理是「checker 的 `no-external-backend` 臂 allowlist **同步加入**该 kernel leaf」——继续往同一张字面表里加项。这种修法在下一次搬文件时必然再红一次，因为它判的不是要证的性质。

<!-- dedup-ref -->
同源在飞任务与职责划分（仅作追溯；本任务与该任务互不构成任何依赖关系，也不要求对方先做任何事）：`gap-pec-checkers-pin-pre-move-import-specifiers`（`todo`，`goal_ac: AC-1091`）在同一提交后立案，其 AC 集合**已经点名**要修 `pec-003:no-external-backend` 与 `pec-005:no-external-backend` 两臂，Touches 也含本文件。因此本任务**不重复它的编辑工作量**：先看这两臂是否已被修复。

**本任务的职责（AC-1090 专有，且不让 AC-1090 悬空）**

1. **判定条件化，不自设等待**：执行时先跑 criterion。若两臂已绿（由既有落地修复），本任务交付的是 **AC-1090 的独立验收**——咬合控制、反空转下限、未削弱断言三组读数（见 AC3/AC4/AC5），并如实记录「编辑来自哪次落地」，不把别人的 diff 记成自己的交付；若仍红，则本任务自行完成修复（做法见下），不把责任推给任何未完成的同行任务。
2. **咬合控制是 AC-1090 自己的验收面**：AC-1090 要的是「无外部图数据库」。修复后必须证明这条断言**仍能取假**——注入真实的外部后端依赖（裸包 `neo4j-driver`）与仓外相对路径，臂必须判红；同一 import 集合放在更深目录，臂必须判绿。三条读数两红一绿，缺一条视为未验（硬规则 4：一个结构上不可能取假的量不是测量）。

**修复做法（仅在 AC1 仍红时执行；不放松断言，只换测量方式）**

1. 把 import 边界提成一个**导出的纯函数**（建议 `judgeImportBoundary({ code, filePath, repoRoot })` → `{ state, specifiers, problems }`），按**解析后的路径**判：`node:*` 允许；非相对/非绝对说明符（裸包）拒；相对/绝对说明符 `path.resolve(path.dirname(filePath), spec)` 后要求 ①落在 `repoRoot` 内 ②无 `node_modules` 段 ③盘上存在。落在仓内 = 「不是外部后端」，与目录深度无关。
2. 两臂（`:836` / `:1973`）改调该函数，删除两串字面量；pec-003 臂保留「必须用 `node:fs`」，pec-005 臂保留「扫到的 import 数 ≥3」的反空转下限；两臂都保留现有 backend/network 标识符扫描。
3. 5b 同簇清扫：`grep -nE '=== "\.\./|=== "\./' scripts/analysis/pec-*.mjs` 现在命中 2 处（就是这两臂）；改完须为 0。
4. criterion 文本、`expect`、任何 AC 记录都不动——判据仍是 `node scripts/analysis/pec-003-005-graph-history.mjs --check`。

⛔ 不做：①把 allowlist 写成「再多列几个新路径字面量」（下次搬家同样会红）；②删掉 / 降级 `no-external-backend` 臂或让它对任意 import 恒绿；③改 criterion / expect / AC 记录来让红消失；④把同行任务的 diff 当成本任务的交付。

## AC

- [ ] AC1 criterion 取真：`node scripts/analysis/pec-003-005-graph-history.mjs --check` 退出码 0，`pec-003:no-external-backend` 与 `pec-005:no-external-backend` 两行均为 `[pass]`，末部 `summary: arms=31 pass=31 …` 与 `verdict: pass`（贴逐字尾部；改前对照为 `pass=29 fail=2 verdict: fail`）。
- [ ] AC2 判定不再是字面表：`grep -cE 'spec === "\.\./|spec === "\./' scripts/analysis/pec-003-005-graph-history.mjs` ⇒ 0（改前 ⇒ 2），且 `grep -n 'path.resolve' scripts/analysis/pec-003-005-graph-history.mjs` 的命中位于 import 边界判定体内（贴两条命令与输出）。
- [ ] AC3 咬合控制（本任务的核心验收，三条读数必须两红一绿）：对 `import x from "neo4j-driver"` 的代码调用边界判定 ⇒ problems 非空且点名该说明符；对 `import x from "../../../../outside/x.ts"` ⇒ 同样非空；对「同一 import 集合 + 更深一层 filePath」⇒ 判定通过（贴可复现命令与三段输出）。
- [ ] AC4 反空转下限仍在：pec-003 臂在缺 `node:fs` 时报红、pec-005 臂在 import 数不足时报红，各一条命令可复现（贴输出）。
- [ ] AC5 未削弱断言：`grep -c 'arm("' scripts/analysis/pec-003-005-graph-history.mjs` 改前/改后相等（当前 31）；`git diff` 的删除行里不含任何 `arm(` 注册、不含把 `FAIL` 改成 `NOT_EVALUATED`（贴计数与 diff 删除行清单）。
- [ ] AC6 交付归属如实：贴 `git log -1 --format=%H -- scripts/analysis/pec-003-005-graph-history.mjs` 与本次判据改动行；若修复由既有落地完成，明写「本任务未编辑该判定，只做验收」；若由本任务完成，贴本任务的改动（贴命中的落地 hash 与说明）。
- [ ] AC7 测试绿且覆盖控制：`node --test plugin/test/pec-graph-store.test.mjs plugin/test/pec-history-query.test.mjs plugin/test/pec-theme-identity.test.mjs` ⇒ `fail 0`，且 AC3 三条控制至少各有一条 `test(...)` 断言落在上述文件里（贴 pass/fail 计数与 test 名；基线 tests 36 / pass 36 / fail 0）。
- [ ] AC8 5b 清扫读数：`grep -nE '=== "\.\./|=== "\./' scripts/analysis/pec-*.mjs` 改后 ⇒ 0 处；改前 ⇒ 2 处（`scripts/analysis/pec-003-005-graph-history.mjs:842-849`、`:1978`），两侧都贴。
- [ ] AC9 schema：`node plugin/scripts/task-schema-check.ts tasks/gap-pec-import-boundary-arm-layout-literal.md` ⇒ exit 0。

## DoD

- **真实落地（DIR-026 Reading A）**：AC-1090 的 criterion **实跑**绿——贴 `node scripts/analysis/pec-003-005-graph-history.mjs --check` 的完整尾部（两臂 `[pass]` + `summary: arms=31 pass=31` + `verdict: pass`）。⛔「代码改了」「单测绿」「同行任务已立案」都不等于 criterion 绿。
- **咬合面可证**：AC3 的三条读数两红一绿、互不同形——证明修复后「无外部图数据库」这条断言**仍能取假**，不是把红换成了恒绿。若三条全绿或全红，本任务视为未落地。
- **归属如实**：任务体写明这次判据改动来自哪一次落地（本任务或既有落地），贴对应 hash；不把别人的 diff 记成自己的交付，也不把「别人已修好」当成本任务的工作量。
- **不放松判据**：`git diff --stat` 与删除行清单里没有 criterion / expect / AC 记录的改动，也没有删除任何 `arm(` 注册。
- **goal 侧翻面**：AC-1090 在 goal-driver 下一轮由 fail 翻 pass；读数取自落地时刻之后的轮次，并把那一行贴回本任务。

## Touches

- scripts/analysis/pec-003-005-graph-history.mjs
- plugin/test/pec-graph-store.test.mjs
- plugin/test/pec-history-query.test.mjs
- plugin/test/pec-theme-identity.test.mjs
- docs/references/pec-graph-contract.md
- tasks/gap-pec-import-boundary-arm-layout-literal.md
