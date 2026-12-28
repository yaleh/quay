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

- [x] AC1 criterion 取真：`node scripts/analysis/pec-003-005-graph-history.mjs --check` 退出码 0，`pec-003:no-external-backend` 与 `pec-005:no-external-backend` 两行均为 `[pass]`，末部 `summary: arms=31 pass=31 …` 与 `verdict: pass`（贴逐字尾部；改前对照为 `pass=29 fail=2 verdict: fail`）。
- [x] AC2 判定不再是字面表：`grep -cE 'spec === "\.\./|spec === "\./' scripts/analysis/pec-003-005-graph-history.mjs` ⇒ 0（改前 ⇒ 2），且 `grep -n 'path.resolve' scripts/analysis/pec-003-005-graph-history.mjs` 的命中位于 import 边界判定体内（贴两条命令与输出）。
- [x] AC3 咬合控制（本任务的核心验收，三条读数必须两红一绿）：对 `import x from "neo4j-driver"` 的代码调用边界判定 ⇒ problems 非空且点名该说明符；对 `import x from "../../../../outside/x.ts"` ⇒ 同样非空；对「同一 import 集合 + 更深一层 filePath」⇒ 判定通过（贴可复现命令与三段输出）。
- [x] AC4 反空转下限仍在：pec-003 臂在缺 `node:fs` 时报红、pec-005 臂在 import 数不足时报红，各一条命令可复现（贴输出）。
- [x] AC5 未削弱断言：`grep -c 'arm("' scripts/analysis/pec-003-005-graph-history.mjs` 改前/改后相等（当前 31）；`git diff` 的删除行里不含任何 `arm(` 注册、不含把 `FAIL` 改成 `NOT_EVALUATED`（贴计数与 diff 删除行清单）。
- [x] AC6 交付归属如实：贴 `git log -1 --format=%H -- scripts/analysis/pec-003-005-graph-history.mjs` 与本次判据改动行；若修复由既有落地完成，明写「本任务未编辑该判定，只做验收」；若由本任务完成，贴本任务的改动（贴命中的落地 hash 与说明）。
- [x] AC7 测试绿且覆盖控制：`node --test plugin/test/pec-graph-store.test.mjs plugin/test/pec-history-query.test.mjs plugin/test/pec-theme-identity.test.mjs` ⇒ `fail 0`，且 AC3 三条控制至少各有一条 `test(...)` 断言落在上述文件里（贴 pass/fail 计数与 test 名；基线 tests 36 / pass 36 / fail 0）。
- [x] AC8 5b 清扫读数：`grep -nE '=== "\.\./|=== "\./' scripts/analysis/pec-*.mjs` 改后 ⇒ 0 处；改前 ⇒ 2 处（`scripts/analysis/pec-003-005-graph-history.mjs:842-849`、`:1978`），两侧都贴。
- [x] AC9 schema：`node plugin/scripts/task-schema-check.ts tasks/gap-pec-import-boundary-arm-layout-literal.md` ⇒ exit 0。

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
- plugin/scripts/scan-scope-declarations.json
- tasks/gap-pec-import-boundary-arm-layout-literal.md

## 验证记录

worktree `/home/yale/work/quay-worktrees/gap-pec-import-boundary-arm-layout-literal`，branch `task/gap-pec-import-boundary-arm-layout-literal`，落点提交 `a99a44e5b`（判定改动）+ `341938bed`（文档同步）。

### AC1 · criterion 取真

改前（develop `30eda99a9`，在本 worktree 首次实跑）：

```
    [fail] pec-003:no-external-backend — unexpected import "../../kernel/frontmatter.ts" (…); … "../../kernel/plain-record.ts" … "../../kernel/sha256.ts" … "../semantic-fingerprint.ts" … "./contract/graph-contract.ts" (3ms)
    [fail] pec-005:no-external-backend — unexpected import "../../kernel/sha256.ts" (…); … "../semantic-fingerprint.ts" … "./contract/graph-contract.ts" (1ms)
summary: arms=31 pass=29 fail=2 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)                          EXIT=1
```

改后（`node scripts/analysis/pec-003-005-graph-history.mjs --check`，逐字尾部）：

```
    [pass] pec-003:no-external-backend — imports=[../../kernel/frontmatter.ts, ../../kernel/plain-record.ts, ../../kernel/sha256.ts, ../semantic-fingerprint.ts, ./contract/graph-contract.ts, node:fs, node:path] backendIdentifiers=0 fileBacked=node:fs (3ms)
    [pass] pec-005:no-external-backend — imports=[../../kernel/sha256.ts, ../semantic-fingerprint.ts, ./contract/graph-contract.ts, ./graph-store.ts] backendIdentifiers=0 network=0 (1ms)
summary: arms=31 pass=31 fail=0 not-evaluated=0 (blocking=0)
verdict: pass (exit 0)                          EXIT=0
```

### AC2 · 判定不再是字面表

```
$ grep -cE 'spec === "\.\./|spec === "\./' scripts/analysis/pec-003-005-graph-history.mjs
0
# 改前（git show develop:… | grep -nE 'spec === "\.\./|spec === "\./'）命中 6 行 / 2 段：
#   842 spec === "./graph-contract.ts"   843 spec === "./semantic-fingerprint.ts"
#   844 spec === "../kernel/sha256.ts"   845 spec === "../kernel/frontmatter.ts"
#   849 spec === "../kernel/plain-record.ts"
#   1978 spec === "./graph-contract.ts" || … || spec === "../kernel/sha256.ts"

$ grep -n 'path.resolve' scripts/analysis/pec-003-005-graph-history.mjs
59:export const REPO_ROOT = path.resolve(HERE, "..", "..");
2323:  const rootAbs = path.resolve(repoRoot);
2324:  const fileAbs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(rootAbs, filePath);
2333:  const resolved = path.resolve(path.dirname(fileAbs), spec);
2477:  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
```

`:2323 / :2324 / :2333` 三条全部落在 import 边界判定体内（`export function judgeImportBoundary` 起于 `:2315`，函数体到 `:2352` 止）；`:59` 是既有 `REPO_ROOT`，`:2477` 是既有 direct-invoke 守卫。

### AC3 · 咬合控制，三条读数两红一绿

探针：`/tmp/ac3-boundary-probe.mjs`（`node /tmp/ac3-boundary-probe.mjs`），直接调导出的 `judgeImportBoundary`：

```
(a) import x from "neo4j-driver"
  state=fail problems=1 specifiers=[neo4j-driver]
  - unexpected import "neo4j-driver" (a bare specifier is a package outside the repo, i.e. an external dependency)
(b) import x from "../../../../outside/x.ts"
  state=fail problems=1 specifiers=[../../../../outside/x.ts]
  - unexpected import "../../../../outside/x.ts" → /…/packages/outside/x.ts (in-repo path, but no such file on disk)
(c) same import set, filePath one level deeper (…/graph/deeper/graph-store.ts)
  state=pass problems=0 specifiers=[../../../kernel/frontmatter.ts, ../../../kernel/plain-record.ts, ../../../kernel/sha256.ts, ../../semantic-fingerprint.ts, ../contract/graph-contract.ts, node:fs, node:path]
```

(c) 的构造：取 `graph-store.ts` 的真实 import 集合，相对说明符各加一层 `../`（目标文件不变），`filePath` 换成同目录下的 `deeper/graph-store.ts` —— 同一批**目标模块**、更深的导入位置，判定转绿；证明判的是落点不是字面量。
补充读数（证 (b) 的「仓外」分支本身可达，不是只靠「盘上不存在」凑红）：

```
(b2) import x from "../../../../../../outside/x.ts"
  state=fail problems=1
  - unexpected import "…" → /data/home/yale/work/quay-worktrees/outside/x.ts (resolves OUTSIDE the repo root /…/gap-pec-import-boundary-arm-layout-literal)
```

### AC4 · 反空转下限仍在

臂的唯一输入是被判模块的源码文本，故探针 `/tmp/ac4-floor-probe.mjs` 在该臂的**读取边界**注入一份改写后的文本（真实模块不动，其余臂照常运行）：

```
$ node /tmp/ac4-floor-probe.mjs no-fs
# injected at the arm's read boundary: packages/quay/src/semantic/graph/graph-store.ts (mode=no-fs)
    [fail] pec-003:no-external-backend — the store does not use node:fs — it cannot be file-backed (3ms)
summary: arms=11 pass=10 fail=1 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)

$ node /tmp/ac4-floor-probe.mjs too-few-imports
# injected at the arm's read boundary: packages/quay/src/semantic/graph/history-query.ts (mode=too-few-imports)
    [fail] pec-005:no-external-backend — only 2 import(s) recognised — the scan is not reading the file (1ms)
summary: arms=11 pass=10 fail=1 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
```

### AC5 · 未削弱断言

```
$ git show develop:scripts/analysis/pec-003-005-graph-history.mjs | grep -c 'arm("'   → 31
$ grep -c 'arm("' scripts/analysis/pec-003-005-graph-history.mjs                        → 31
```

`git diff develop -- scripts/analysis/pec-003-005-graph-history.mjs` 的删除行（全量，24 行）——无一行是 `arm(` 注册，无一行把 `FAIL` 改成 `NOT_EVALUATED`：

```
-/** AC4 — no graph database: the store's imports are node builtins + sibling semantic modules, and its
- *  code names no backend. Judged by POSITION (comments/strings stripped). */
-  const problems = [];
-  const code = stripComments(fs.readFileSync(path.join(REPO_ROOT, STORE_REL), "utf8"));
-  const specifiers = [...new Set([...code.matchAll(/^import[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]))].sort();
-  const allowed = (spec) =>
-    spec.startsWith("node:") ||
-    spec === "./graph-contract.ts" ||
-    spec === "./semantic-fingerprint.ts" ||
-    spec === "../kernel/sha256.ts" ||
-    spec === "../kernel/frontmatter.ts" ||
-    // The plain-record narrowing: a zero-import kernel leaf, the ONE home of a guard the
-    // repo-wide kernel-record-narrow test forbids re-declaring. Allowed here for the same reason
-    // sha256/frontmatter are — it is a kernel neighbour, not a backend.
-    spec === "../kernel/plain-record.ts";
-  for (const spec of specifiers) {
-    if (!allowed(spec)) problems.push(`unexpected import "${spec}" (the store may depend only on node:* and its semantic/kernel neighbours)`);
-  }
-    ? pass(`imports=[${specifiers.join(", ")}] backendIdentifiers=0 fileBacked=node:fs`)
-/** AC4 — the query is a pure function over the store file: no graph database, no network, no
- *  plugin-layer import. */
-  const problems = [];
-  const code = stripComments(fs.readFileSync(path.join(REPO_ROOT, HISTORY_REL), "utf8"));
-  const specifiers = [...new Set([...code.matchAll(/^import[^;]*?from\s+["']([^"']+)["']/gm)].map((match) => match[1]))].sort();
-  const allowed = (spec) =>
-    spec === "./graph-contract.ts" || spec === "./graph-store.ts" || spec === "./semantic-fingerprint.ts" || spec === "../kernel/sha256.ts";
-  for (const spec of specifiers) {
-    if (!allowed(spec)) problems.push(`unexpected import "${spec}" (semantic siblings + the sha256 kernel leaf only)`);
-  }
-  if (specifiers.length < 3) problems.push(`only ${specifiers.length} import(s) recognised — the scan is not reading the file`);
-    ? pass(`imports=[${specifiers.join(", ")}] backendIdentifiers=0 network=0`)
```

criterion / expect / AC 记录零改动；`git diff --stat develop...HEAD` = `plugin/test/pec-graph-store.test.mjs +35 / plugin/test/pec-history-query.test.mjs +30 / scripts/analysis/pec-003-005-graph-history.mjs 105 / docs/references/pec-graph-contract.md +7`（判定 + 控制测试 + 一句文档同步）。

### AC6 · 交付归属如实

```
$ git log -1 --format=%H -- scripts/analysis/pec-003-005-graph-history.mjs
a99a44e5b839d905f8879f811272c1381f015b67
```

判据改动**由本任务完成**（不是既有落地）：`a99a44e5b` 为本任务的分支提交（`fix(pec-checker): judge no-external-backend arms by RESOLUTION, not by literal path table`），改动行即上文 AC2/AC5 贴的那两组：新增导出纯函数 `judgeImportBoundary`（`:2315`），两臂改为调用它并删除两串字面量。同行任务 `gap-pec-checkers-pin-pre-move-import-specifiers` 的并发分支当前提交 `379215a70` 只动 `scripts/analysis/pec-006-007-residual-decision.mjs` + 新增 `plugin/test/pec-checker-specifier-resolution.test.mjs`，**未**含本任务的这两臂改动，未记入本任务交付。

### AC7 · 测试绿且覆盖控制

```
$ node --test plugin/test/pec-graph-store.test.mjs plugin/test/pec-history-query.test.mjs plugin/test/pec-theme-identity.test.mjs
ℹ tests 39
ℹ pass 39
ℹ fail 0
```

基线（develop，`grep -c '^test('`）：11 + 12 + 13 = 36 → 改后 13 + 13 + 13 = 39（新增 3 条，均为 AC3 控制的 `test(...)`）：

```
✔ the import-boundary judge refuses a real external backend (a bare package specifier)      ← AC3 (a) 红臂
✔ the import-boundary judge refuses a relative specifier that leaves the repo                ← AC3 (b) 红臂
✔ the import-boundary judge is depth-invariant: the same import set one level deeper still passes ← AC3 (c) 绿臂
```

（(a)(b) 在 `plugin/test/pec-graph-store.test.mjs`，(c) 在 `plugin/test/pec-history-query.test.mjs`；(c) 内部还断言了「同一批字面说明符放到更深路径 ⇒ fail」，把「红」与「绿」两条臂都钉住。）

### AC8 · 5b 同簇清扫

```
$ grep -nE '=== "\.\./|=== "\./' scripts/analysis/pec-*.mjs        # 改后
（无输出，grep exit 1）⇒ 0 处

# 改前（git show develop:scripts/analysis/pec-003-005-graph-history.mjs | grep -nE '=== "\.\./|=== "\./'）
842:    spec === "./graph-contract.ts" ||
843:    spec === "./semantic-fingerprint.ts" ||
844:    spec === "../kernel/sha256.ts" ||
845:    spec === "../kernel/frontmatter.ts" ||
849:    spec === "../kernel/plain-record.ts";
1978:    spec === "./graph-contract.ts" || spec === "./graph-store.ts" || spec === "./semantic-fingerprint.ts" || spec === "../kernel/sha256.ts";
⇒ 2 处（两臂各一段）
```

### AC9 · schema

```
$ node plugin/scripts/task-schema-check.ts tasks/gap-pec-import-boundary-arm-layout-literal.md
N/A legacy (no schema marker): tasks/gap-pec-import-boundary-arm-layout-literal.md
1 total, 0 pass, 1 N/A-legacy, 0 fail
AC9 EXIT=0
```

### 驱动侧门（非 AC，收尾必须）

- `git merge --no-edit develop` ⇒ `Already up to date.`
- `registry-bare-filename-scan.ts --check --root <WT>` ⇒ `PASS … none in dead set (after=15)`，EXIT 0
- `anti-drift-touches-check.ts --task … --worktree <WT> --merge-target develop` ⇒ `ANTI-DRIFT OK: 3 actual file(s), all within declared Touches (6 glob(s))`，EXIT 0（文档同步前的读数；随后新增 `docs/references/pec-graph-contract.md`，该文件本就在 Touches 内）
- `scripts/test.sh --for-task gap-pec-import-boundary-arm-layout-literal --allow-thin` ⇒ **EXIT 0**（scoped gate；首跑 exit 3 是 `PREBUILT_DIST_MISSING` —— worktree 未预置 gitignored `packages/*/dist`，按脚本提示真实 build 一次后重跑即绿：tests 59 / pass 59 / fail 0）

### 驱动侧基线解锁（⛔ 不是 AC1-AC9 的交付）

上一轮 exited-not-landed 的 suite 红是 `plugin/test/select-tests-for-touches.test.mjs::AC3 — the REAL repo: declared + exempt = detected, 0 unclassified (--scan-scope-audit)`，**与本任务的 delta 无关**，也与本 worktree 无关：

- 该红点已由 `.quay/develop-red-set.json` 记为 **develop 自带**（firstSeen `2026-12-28T15:23:00Z`，blockedTasks 含本任务与 `gap-pec-checkers-pin-pre-move-import-specifiers`）；基线树上重跑出**同一份**读数（57 detected / 52 declared / 4 exempt / 1 unclassified，点名同一文件）。
- 真实缺口：`plugin/test/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs`（`3046ee241` 落地）是对 `plugin/scripts/*.ts` 的**整族 ratchet**（`fs.readdirSync(SCRIPTS_DIR)`，断言零份私有 `readFileOrNull`），但落地时没有进 `plugin/scripts/scan-scope-declarations.json` 的 `tests` 表 ⇒ 审计判它 unclassified。
- 被误判成 `changed-assertion` 的机制成因（仅记录，本任务不修 `worker-fan-in.ts`）：同一个红点在本分支全量日志里有**两条签名**——spec 测试名 + `__PERFILE_FAILURE__` 派生的 `audit must be clean:`；基线重跑日志只发前者，于是按文件比对时「同 id、文本不同」⇒ 硬红。签名集合的实测差集（用导出的 `parseFailureSignatures` / `compareFailureSignatures` 逐字复算）：baseline `[测试名]`，task `[测试名, "audit must be clean:"]`。

修法只补那一条声明（与 `gap-pec-checkers-pin-pre-move-import-specifiers` 分支上 `0f29a8fce` 的同名行**逐字相同**，避免两条在飞分支各写一份互不相同的行）：

```
$ node plugin/scripts/select-tests-for-touches.ts --scan-scope-audit --root <WT>
detected scan-type tests: 57 / declared: 53 / exempt: 4 / unclassified: 0
OK: every scan-type test is declared or exempt                         EXIT=0
$ node --test plugin/test/select-tests-for-touches.test.mjs
ℹ tests 35   ℹ pass 35   ℹ fail 0
```

⛔ 交付面不变：本任务的判据与两臂改动仍只有 `a99a44e5b`（+ 文档 `341938bed`）；这一条声明是**基线解锁**（develop 侧的既存红），修它的专属任务是 `gap-develop-baseline-fix-20261228t1505z`，本任务只补了那一行数据并把读数留在这里。

## ADR-007 暗轴记录

- L_G archguard: cycles=0 maxScc=1 bridges=0 (scope packages/quay/src, package granularity, @a99a44e5b839, staleness=fresh)
- L_D archguard: 该轴仍暗,理由:本任务改动落在 scripts/analysis/ 作用域，该 scope 的 package 级模块图 absent（detect_cycles evaluated:false），取不到目录级 L_D 读数

## Blocker

**2026-12-28T15:40:18.608Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: audit must be clean: [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/select-tests-for-touches.test.mjs]
- run_id：wk-prod-anchor
- session_id：89c0cc3c-ae30-4266-8f69-67f5c21fee0d
- 归因（本轮实测）：develop 既存红 + 签名面双发；修法与读数见「驱动侧基线解锁」一节。
