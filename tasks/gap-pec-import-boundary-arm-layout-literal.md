---
id: gap-pec-import-boundary-arm-layout-literal
title: AC-1090 判据红：`pec-003/005:no-external-backend` 两臂的 allowlist
  是旧目录字面量，4fafa8377 把模块搬进 semantic/graph/ 后把仓内 kernel/semantic 邻居判成「外部后端」⇒
  改为解析后的仓内判定 + 正/负控制
status: todo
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

这串字面量编码的是**旧布局**：模块还平铺在 `packages/quay/src/semantic/` 时，`../kernel/*` 就是核、`./graph-contract.ts` 就是同目录。commit `4fafa8377`（`refactor(semantic): extract semantic/graph/ so the semantic package is no longer one size-qualified god package`，2026-12-28 22:08）把 `graph-store.ts` / `history-query.ts` / `theme-identity.ts` / `graph-contract.ts` 移进 `packages/quay/src/semantic/graph/` 后，同一批 import 的相对深度就变了：

```
graph-store.ts:42-45    ../../kernel/sha256.ts · ../../kernel/plain-record.ts · ../../kernel/frontmatter.ts · ../semantic-fingerprint.ts · ./contract/graph-contract.ts
history-query.ts:49-52  ./contract/graph-contract.ts · ./graph-store.ts · ../../kernel/sha256.ts · ../semantic-fingerprint.ts
```

依赖集合、依赖性质、以及 AC 断言的那个事实（只用 `node:fs` 读写一个 JSON 文件，不连任何图数据库）**一件都没变**；变的只是 import 字符串的相对深度。字面 allowlist 于是把**仓库内**的 kernel/semantic 邻居判成「外部后端」——判据红的不是 AC 的性质，是测量器（硬规则 4b：代理量偏离实际）。

**为什么早先的修复没有挡住这一次**：PEC-003（`tasks/PEC-003.md:175-177`）当时的处理是「checker 的 `no-external-backend` 臂 allowlist **同步加入**该 kernel leaf」——继续往同一张字面表里加项。这种修法在下一次搬文件时必然再红一次，因为它判的不是要证的性质；PEC-003 自己的回填就写在同一条教训（硬规则 5b）的正上方。

<!-- dedup-ref --> 关联（仅可追溯，不是前置，也不构成 depends_on）：`PEC-003` / `PEC-004` / `PEC-005`（均 done，`goal_ac: AC-1090`）是 AC-1090 的原始落地任务；`gap-ac237-criterion-stale-acceptance-runner-moved`（done）是「判据随文件搬走而 stale」的同族先例——它落的防复发检查 `packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` 只覆盖 `goals/*.md` 的 criterion 字面量，**不覆盖 analysis 脚本内部的 import allowlist**，本任务命中的正是这块未覆盖面。

**做法（把判定换成性质判定，并且让新判定比现在更难满足，而不是更松）**：

1. 把 import 边界提成一个**导出的纯函数**（建议 `judgeImportBoundary({ code, filePath, repoRoot })` → `{ state, specifiers, problems }`），规则按**解析后的路径**判：
   - `node:*` ⇒ 允许（唯一被允许的裸说明符形态）；
   - 非相对、非绝对说明符（裸包，如 `neo4j-driver`）⇒ **拒**——这正是「外部依赖」的形态；现有实现里这条要靠第二道正则在已剥离注释的正文里碰词，等于把 ①的漏判让给 ②兜底；
   - 相对/绝对 ⇒ `path.resolve(path.dirname(filePath), spec)`，要求 ①落在 `repoRoot` 内 ②路径中无 `node_modules` 段 ③盘上存在（悬空 import 同样报红）。落在仓内 = 「不是外部后端」，与目录深度无关。
2. 两臂（`:836` / `:1973`）都改调该函数，**删掉**那两串字面量；pec-003 臂保留「必须用 `node:fs`」项，pec-005 臂保留「扫到的 import 数 ≥3」的反空转下限；两臂都保留现有的 backend/network 标识符扫描。
3. 加控制，证明新判定**能取假**（否则就是把红换成恒真）：裸包 `neo4j-driver` 必红、仓外相对路径 `../../../../outside/x.ts` 必红、把同一 import 集合放到更深一层 filePath（说明符相应加一层 `../`）必绿。
4. 5b 同簇清扫：`grep -nE '=== "\.\./|=== "\./' scripts/analysis/pec-*.mjs` 现在命中 2 处（就是这两臂，均在 `pec-003-005-graph-history.mjs`）；改完必须为 0。同一集合里若还有「以字面路径当外部性判据」的臂，一并修（同一原则，不限于被报出来的那一个）。
5. criterion 文本、`expect`、任何 AC 记录都不动——判据仍是 `node scripts/analysis/pec-003-005-graph-history.mjs --check`，修的是测量器实现。

⛔ 不做：①把新 allowlist 写成「再多列几个新路径字面量」（下次搬家同样会红，且它仍不是性质判定）；②删掉 / 降级 `no-external-backend` 臂，或让它对任意 import 恒绿（那是放松判据，与本次红无关）；③改 criterion / expect / AC 记录来让红消失。

## AC

- [ ] AC1 判据取真：`node scripts/analysis/pec-003-005-graph-history.mjs --check` 退出码 0，输出含 `pec-003:no-external-backend` 与 `pec-005:no-external-backend` 两行且均为 `[pass]`，末部 `summary: arms=31 pass=31 …` 与 `verdict: pass`（贴逐字尾部；改前对照为 `pass=29 fail=2 verdict: fail`）。
- [ ] AC2 字面 allowlist 归零：`grep -cE 'spec === "\.\./|spec === "\./' scripts/analysis/pec-003-005-graph-history.mjs` ⇒ 0；改前同一条命令 ⇒ 2（贴改前/改后两读数）。
- [ ] AC3 判定按解析后的路径：`grep -n 'path.resolve' scripts/analysis/pec-003-005-graph-history.mjs` 命中的那一处就在 import 边界函数体内；该函数被导出于模块（`grep -nE '^export function judgeImportBoundary' …` 命中 1）；两臂对它的调用点计数为 2（贴三条命令与输出）。
- [ ] AC4 负控制①（裸包必须红）：对一段含 `import x from "neo4j-driver"` 的代码调用 `judgeImportBoundary`，返回 `state !== "pass"` 且 problems 文本点名 `neo4j-driver`（贴可复现命令与输出）。
- [ ] AC5 负控制②（仓外相对路径必须红）：对 `import x from "../../../../outside/x.ts"` 同一判定返回非空 problems（贴输出）。
- [ ] AC6 正控制③（布局无关）：把 graph-store.ts 现有 import 集合配一个**更深一层**的 filePath（说明符相应加一层 `../`）判定仍为 pass——证明判定不看目录深度（贴输出）。
- [ ] AC7 反空转下限未被削弱：pec-005 臂对空 import 集合仍报红（`specifiers.length < 3` 一类的下限仍生效）、pec-003 臂在缺 `node:fs` 时仍报红，各一条命令可复现（贴输出）。
- [ ] AC8 测试绿且含新断言：`node --test plugin/test/pec-graph-store.test.mjs plugin/test/pec-history-query.test.mjs plugin/test/pec-theme-identity.test.mjs` ⇒ `fail 0`，且 AC4/AC5/AC6 三条控制至少各有一条 `test(...)` 断言落在上述文件里（贴 pass/fail 计数与 test 名；基线为 tests 36 / pass 36 / fail 0）。
- [ ] AC9 5b 清扫留痕：`grep -nE '=== "\.\./|=== "\./' scripts/analysis/pec-*.mjs` 改后 ⇒ 0 处命中；改前 ⇒ 2 处（`scripts/analysis/pec-003-005-graph-history.mjs:842-849`、`:1978`），两侧读数都贴。
- [ ] AC10 schema：`node plugin/scripts/task-schema-check.ts tasks/gap-pec-import-boundary-arm-layout-literal.md` ⇒ exit 0。

## DoD

- **真实落地（DIR-026 Reading A）**：AC-1090 的 criterion **实跑**绿——贴 `node scripts/analysis/pec-003-005-graph-history.mjs --check` 的完整尾部（两臂 `[pass]` + `summary: arms=31 pass=31` + `verdict: pass`）。⛔ 「代码改了」「测试文件存在」「单测绿」都不等于 criterion 绿。
- **失效面可证**：同一份提交上，AC4（裸包）与 AC5（仓外相对路径）确实判红、AC6（更深布局）确实判绿——三条控制必须不同形；三条若全绿，本任务视为未落地（硬规则 4：一个结构上不可能取假的量不是测量）。
- **不留字面表**：整个 `scripts/analysis/pec-*.mjs` 集合里，「以字面相对路径当外部性判据」的 allowlist 计数为 0（`grep -nE '=== "\.\./|=== "\./'`），贴改前 2 / 改后 0 的对照。
- **文档不漂**：`docs/references/pec-graph-contract.md:370` 对该臂的描述与新判定一致（一句话级改动即可；不得留下「列举字面路径」的旧说法）。
- **不放松判据的证据**：本任务 diff 里不出现 criterion / expect / AC 记录的改动——`git diff --stat` 只含 `scripts/analysis/pec-003-005-graph-history.mjs`、上述测试文件、`docs/references/pec-graph-contract.md`、本任务文件。
- **goal 侧翻面**：AC-1090 在 goal-driver 下一轮由 fail 翻 pass（读数取自落地时刻之后的轮次，并把那一行贴回本任务）。

## Touches

- scripts/analysis/pec-003-005-graph-history.mjs
- plugin/test/pec-graph-store.test.mjs
- plugin/test/pec-history-query.test.mjs
- plugin/test/pec-theme-identity.test.mjs
- docs/references/pec-graph-contract.md
- tasks/gap-pec-import-boundary-arm-layout-literal.md
