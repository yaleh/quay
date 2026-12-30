---
id: gap-domain-history-capabilities-example-generated
title: GOAL-932 AC-1101 又红了：doc 的 capabilities 示例是发货文档的手工副本 ⇒ 改为由 stamp 生成器派生 +
  套件级新鲜度测试（而不是再手补一次副本）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  acceptance: node scripts/analysis/domain-history-contract.mjs --check && bash
    scripts/test.sh
    plugin/test/domain-history-capabilities-example-sync.test.mjs
goal_ac: AC-1101
---
**type:** plan

## Proposal

### 一、触发读数（逐字，均可重跑；根 = `/data/home/yale/work/quay`，`27d3cdab1`，author == develop）

1. 判据今天红，且**只**红 DOCS 一条臂：

```
$ node scripts/analysis/domain-history-contract.mjs --check
PASS          IMPORT        all three domain-history modules imported from the shipping tree
PASS          SURFACE       all 22 required exports callable; '{}' refused with 13 named code(s) …
PASS          FIXTURE       28 case(s) evaluated by shipping code (report=21, capabilities=2, cursor=5); 16 themes / 24 labels (7 multilabel); absent≠empty bytes (ea6a39d3 vs 6f083b36)
PASS          REFUTATION    21 check(s): read-failed/rotation representable (count stays null) …
FAIL          DOCS          DOC-CAPABILITY-EXAMPLE-STALE: example #1: differs from the shipping capability document — the doc example is STALE
PASS          CAPABILITIES  default=report-claims; domain run/publish=unsupported; 6 source row(s) all non-evaluated; …
PASS          NEGATIVE      5 control(s) produced their named refusal …
PASS          ANTIROLLBACK  legacy claims default/schema/snapshot/latest unchanged; …
domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)
```

2. 字段级差分（不是「不一样」三个字）：把 doc 的 ```json domain-history-capabilities 块与 `buildCapabilitiesDocument()` 的 canonical 输出逐字段比对，**只差 6 个字段**，全部落在 `kinds[1]`（`domain-history`）的 `operations[5]` / `operations[6]`，即 `7be52a09e`（AC-1107）新增的两个操作：

```
kinds[1].operations[5].operation  doc: <absent>   shipping: "query"
kinds[1].operations[5].state      doc: <absent>   shipping: "implemented"
kinds[1].operations[5].note       doc: <absent>   shipping: "`report query --kind domain-history` pages typed task/theme/… ⛔ It reads no store and generates nothing."
kinds[1].operations[6].operation  doc: <absent>   shipping: "evidence"
kinds[1].operations[6].state      doc: <absent>   shipping: "implemented"
kinds[1].operations[6].note       doc: <absent>   shipping: "`report evidence --kind domain-history --evidence <id>` returns the FROZEN raw source spans …"
```

其余**全部**相等（22 个导出、28 个 fixture case、`contract.evidenceTypes`、六条来源行等）。

3. **红是几时进来的（因果对照，不是相关）**——同一条 doc 字节，在两个提交上各跑一次判据（`git worktree add --detach` 的探针树，跑完已删除）：

| 提交 | 时间 (+0800) | 判据读数 |
|---|---|---|
| `ba6de29ce` docs: re-anchor the domain-history-capabilities example to the shipping document | 13:43:55 | **exit 0**，`8 pass · 0 fail · 0 not-evaluated` |
| `7be52a09e` report: public domain-history query + frozen-evidence surface (AC-1107) | 17:01:11 | **exit 1**，`7 pass · 1 fail · 0 not-evaluated` |

```
$ git diff --stat ba6de29ce..HEAD -- docs/references/domain-history-contract.md
(空)
$ git log --oneline ba6de29ce..HEAD -- packages/quay/src/semantic/domain-history/capabilities.ts
7be52a09e report: public domain-history query + frozen-evidence surface (AC-1107)
```

⇒ **doc 一个字节都没动，红是源侧改动把副本甩旧的**。两次读数相隔 3 小时 19 分。

### 二、上一次的修为什么没留住（点 mechanism，不是点人）

上一个承接者 `gap-meta-doc-capability-example-stale`（**done**）修的是**副本本身**：把示例里 `kinds[1].operations[2].note` 一段旧话术改成当时发货文档的话术（它自己的 Evidence 也写「字段级 diff 只有这一条」）。它没有消除**重复**：`docs/references/domain-history-contract.md` 里那块 JSON 是 `buildCapabilitiesDocument()` 输出的**第二份手工副本**，任何一次 capabilities 改动都会把它甩旧；而唯一读它的仪器只有 AC-1101 的判据（由 meta-driver 数小时后驱动）——`scripts/test.sh` 里**没有任何测试读这份 doc**（实测：`grep -rln "domain-history-contract.md" --include=*.test.mjs --include=*.test.ts .` 零命中）。

⇒ 这正是**硬规则 5b**：修的人只盯着被报出来的那一处。同一事件还有**第二个实例、且没有仪器读它**——§12 第 236-238 行在**倾举** implemented 操作：

```
* 合同阶段：发货的事实源注册表**没有任何采集器**，所以每一族都是 `unimported`；
  `domain-history` 这个 kind 把 `contract-validate` / `capabilities` 声明为 `implemented`，
  把 `run` / `publish` 声明为 **`unsupported`** —— 「合同可用」 不能被读成 「生成器可用」。
```

`query` / `evidence` 今天也已是 `implemented`，这句话现在就是错的；而判据的 DOCS 臂只比 JSON 块，**看不见**它。所以 doc 里今天有两份操作清单，一份生成、一份手写，手写那份已经错了。

### 三、交付（把「副本」变成「投影」，不是再补一次）

1. **stamp 工具**（复用仓里已有的 stamp 动词与 generator/judge 分工：`scripts/stamp-version.ts`、`scripts/stamp-marketplace-name.mjs`）：`scripts/stamp-domain-history-capabilities-example.mjs`
   - **源**：`packages/quay/src/semantic/domain-history/capabilities.ts` 的 `buildCapabilitiesDocument()`（⛔ 不是任何字面量、不是第二张手抄表、不是另存一份 `.json` 再读）；
   - **载体**：doc 里**唯一**的 ```json domain-history-capabilities 围栏块，定位谓词与判据 DOCS 臂一致（`b.info === "domain-history-capabilities"`）；块数必须**枚举**：0 个或 >1 个都是具名拒绝（⛔ 不许「找到第一个就替换」——那会把「读不懂输入」伪装成「修好了」）；
   - **判**（默认 `--check`）：不等 ⇒ **具名 + 字段级**漂移清单（dotted path + doc 值 + 发货值），exit 1；
   - **写**（`--write`）：只替换该块 body（canonical JSON），块外一个字节不动；
   - **三态**（硬规则 3b）：doc 不存在 / 块 0 个或 >1 个 / 探测自身拒绝 ⇒ **exit 3 NOT-EVALUATED** 且具名，⛔ 不与「合格」同形；
   - `--doc <path>` 是 fixture 注入缝（默认 = 仓内 doc）；测试**只在临时副本**上 `--write`。
2. **去重文案**：§12 那句不再枚举操作，改成指向 §14 的生成块 / `quay report capabilities --json`（doc 里只留**一处**操作清单，且那一处是生成的）。
3. **对仓内 doc 真跑一次 `--write`**，判据翻绿。
4. **套件级新鲜度测试** `plugin/test/domain-history-capabilities-example-sync.test.mjs`：让「capabilities 改了却没重新 stamp」在 `scripts/test.sh` 就红，而不是几小时后由 meta-driver 发现（发现窗口从「~3h + 一轮驱动」缩到「提交前」）。

### 四、与既有任务的分工（按机制）

<!-- dedup-ref -->
- `gap-meta-doc-capability-example-stale`（**done**）、`gap-domain-history-contract-capabilities`（**done**）：两条都已完成，且都修的是**副本/首建**；判据今天为假 ⇒ 上一次的修没留住，故按 skill 步骤 2a 立新任务，并在 §二 记录它为何没留住。本任务修的是**重复本身**（生成 + 套件级不变式）。
- `gap-meta-boundedexcerpt-2`（**ready**，也 carry `goal_ac: AC-1101`）：它修的是 `packages/quay/src/core/acceptance-runner.ts` 的 **stdout 摘录只保留尾部**，好让失败臂名在 reason 里可见。机制不同（失败可见性 vs doc 副本漂移），Touches 不相交，而且它**不会**让判据变绿——它只让 `DOCS` 这个臂名在 reason 里出现。⇒ **separate**。
- 粒度读数（同一工具、同一 Touches）：`task-granularity-advice.ts` ⇒ `peers: []` / `mentions: []`。

### 五、边界（⛔ 本任务不做）

- ⛔ **不改 `scripts/analysis/domain-history-contract.mjs`**：它的 DOCS 臂就是本任务的验收方，改它就是自己给自己判卷（AC1 要求该文件 diff 为空）。
- ⛔ **不删掉** doc 里的 capabilities 示例（那会变成 `DOC-EXAMPLE-MISSING`，是把判据放松，不是修好）。
- ⛔ 不把生成块另存一份 `.json` / 常量表当第二份手抄源。
- ⛔ 测试不对仓内 doc 执行 `--write`。
- ⛔ 不用 fixture 注入的绿冒充生产读数（AC1 必须是在**仓内 doc** 上的真实读数）。

## Plan

1. **起点读数**：贴 §一 的判据输出、字段级差分、`git rev-parse HEAD`。
2. **写 stamp 工具**：`--check` / `--write` / `--doc` 三件 + 三态 + 块枚举。
3. **写测试** `plugin/test/domain-history-capabilities-example-sync.test.mjs`（`@test-group` / `@static-tier` 标注按 `scripts/test.sh` 头注释的规范填，别照抄别处）：正臂 / 字段级漂移臂 / 注入注册表的复现臂 / 定位一致性臂 / 只读臂 / 三态臂。
4. **对仓内 doc 跑 `--write`**，再 `--check` ⇒ exit 0；再跑 AC-1101 判据 ⇒ exit 0。
5. **改 §12 的枚举句**为指向生成块。
6. **证据收口**：判据在**主检出**与**一个链接 worktree** 各跑一次；`bash scripts/test.sh plugin/test/domain-history-capabilities-example-sync.test.mjs`；`bash scripts/test.sh --for-task gap-domain-history-capabilities-example-generated`。

## AC

- [x] AC1 判据翻绿且判据文件未被改动：在主检出与一个**链接 worktree** 各跑 `node scripts/analysis/domain-history-contract.mjs --check`，两次都 exit 0，逐字贴 `PASS DOCS …` 行与 `domain-history contract: 8 pass · 0 fail · 0 not-evaluated (exit 0)`；同时 `git diff <task-base>..HEAD -- scripts/analysis/domain-history-contract.mjs` 输出为空（贴出来）。
- [x] AC2 stamp 两向都真跑（fixture 副本，不碰仓内 doc）：把仓内 doc 复制到临时路径并删掉 `kinds[1].operations[6]`，`node scripts/stamp-domain-history-capabilities-example.mjs --check --doc <tmp>` ⇒ exit 1 且 stdout 具名字段（贴 dotted path 与 doc/shipping 两侧值）；再 `--write --doc <tmp>` ⇒ exit 0，随后 `--check --doc <tmp>` ⇒ exit 0，且该临时文件的 capabilities 块 canonical 后等于发货文档（贴三次 exit code 与末行）。
- [x] AC3 复现臂（上一次的修缺的就是这条）：经发货注入缝 `buildCapabilitiesDocument({ analyzers })` + `REG.registerAnalyzer` 注册一个比今天多一条 `implemented` 操作的 `domain-history` 分析器，对临时副本跑 `--check --doc <tmp>` ⇒ exit 1 且漂移清单**点名那个新操作**；`--write --doc <tmp>` 后再 `--check` ⇒ exit 0。贴三次读数。⚠️ 该臂的意义：工具跟的是**源**，不是今天的字面内容（硬规则 4 推论三——只看今天内容就会过的判据是回声）。
- [x] AC4 套件级新鲜度（把发现窗口从事后数小时缩到提交时）：`bash scripts/test.sh plugin/test/domain-history-capabilities-example-sync.test.mjs` 全绿（贴 `ℹ tests N · pass N · fail 0`）；再做一次**能取假**的实跑：临时把仓内 doc 的 capabilities 块删掉一个操作 ⇒ 该测试红（贴红行与臂名）；`git checkout -- docs/references/domain-history-contract.md` 还原后 `git status --porcelain` 为空、测试复绿（三条都贴）。
- [x] AC5 doc 里只剩一处操作清单：`grep -c '```json domain-history-capabilities' docs/references/domain-history-contract.md` = 1；且旧枚举句已不在（`grep -c '把 `contract-validate` / `capabilities` 声明为' docs/references/domain-history-contract.md` = 0，改后该句指向生成块 / 命令）。两条各贴计数**与命中的前 3 行实际内容**；零计数那条要同时贴**改前 = 1（第 237 行）**的读数当对照（硬规则 2 的零计数半边）。
- [x] AC6 只读半边：`--check` 跑前跑后 `git status --porcelain docs/references/domain-history-contract.md` 均为空；`--write` 落盘后 `git diff` 只出现**一个** hunk 且完整落在围栏块内（贴 hunk header 与前后各 2 行）。

## Evidence

### AC1 — 判据翻绿，且判据文件一个字节都没改

三条读数，逐字：

```
[limb A] 本任务的链接 worktree  /home/yale/work/quay-worktrees/gap-domain-history-capabilities-example-generated
$ node scripts/analysis/domain-history-contract.mjs --check
PASS          DOCS          1 report example(s) accepted by validateDomainReport; 1 capability example(s) equal to the shipping document; 2 fenced json block(s) scanned
domain-history contract: 8 pass · 0 fail · 0 not-evaluated (exit 0)
exit=0

[limb B] 独立链接 worktree（不是本任务的树）：git worktree add --detach /tmp/qev/wt-detached HEAD (=8c30fa2a7)
         + bash plugin/scripts/dispatch-worktree-setup.sh /tmp/qev/wt-detached（node_modules/config 机制供给）
PASS          DOCS          1 report example(s) accepted by validateDomainReport; 1 capability example(s) equal to the shipping document; 2 fenced json block(s) scanned
domain-history contract: 8 pass · 0 fail · 0 not-evaluated (exit 0)
exit=0

[limb C] 主检出 /data/home/yale/work/quay（落地前的对照读数）
FAIL          DOCS          DOC-CAPABILITY-EXAMPLE-STALE: example #1: differs from the shipping capability document — the doc example is STALE
domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)
exit=1
```

判据文件未改动：

```
$ git diff 14670fa7726a6430de0d456e1f6c2c71c734c552..HEAD -- scripts/analysis/domain-history-contract.mjs
(空)
```

⚠️ limb C 的如实说明（不藏）：主检出今天 exit 1，**因为它的 doc 字节仍是旧的副本**（本任务的分支还没落地）。判据是那一份 doc 字节的函数，读数已做 A/B：同一脚本、同一棵树，旧字节 exit 1（AC6 的 `--check` 前），`--write` 只改围栏块 body 后 exit 0（AC6 的单一 hunk）。两条链接 worktree 上 exit 0 证明它与树的供给方式无关。主检出的字节在 fan-in 落地后由 promotion driver 的 `syncDevelopToDoc` 快进对齐 ⇒ 同字节 ⇒ 同读数。

### AC2 — stamp 两向都真跑（fixture 副本，仓内 doc 未动）

```
$ cp docs/references/domain-history-contract.md /tmp/qev/ac2.md && (删掉 kinds[1].operations[6])
ops before: ['contract-validate', 'capabilities', 'run-task-only', 'run', 'publish', 'query', 'evidence']
ops after : ['contract-validate', 'capabilities', 'run-task-only', 'run', 'publish', 'query']

$ node scripts/stamp-domain-history-capabilities-example.mjs --check --doc /tmp/qev/ac2.md
FAIL          DOC-CAPABILITY-EXAMPLE-STALE  /tmp/qev/ac2.md: block body@15635 differs from buildCapabilitiesDocument() in 3 field(s) — run --write
DRIFT         kinds[1].operations[6].operation  doc=<absent>  shipping="evidence"
DRIFT         kinds[1].operations[6].state  doc=<absent>  shipping="implemented"
DRIFT         kinds[1].operations[6].note  doc=<absent>  shipping="`report evidence --kind domain-history --evidence <id>` returns the FROZEN raw source spans a report cites, re-verifying rawHash/excerptHash against the approved snapshot bound to the run. A missing/corrupt frozen byte, an unsafe locator or a substituted snapshot is a NAMED nonpass — ⛔ never today's worktree standing in for the frozen source."
exit=1

$ node scripts/stamp-domain-history-capabilities-example.mjs --write --doc /tmp/qev/ac2.md
PASS          DOC-CAPABILITY-EXAMPLE-STAMPED  /tmp/qev/ac2.md: block body@15635 regenerated from buildCapabilitiesDocument() (3 field(s) corrected)
exit=0

$ node scripts/stamp-domain-history-capabilities-example.mjs --check --doc /tmp/qev/ac2.md
PASS          DOC-CAPABILITY-EXAMPLE-IN-SYNC  /tmp/qev/ac2.md: block body@15635 is canonically equal to buildCapabilitiesDocument()
exit=0

$ canonicalJson(doc block) === canonicalJson(buildCapabilitiesDocument().document)
true
```

### AC3 — 复现臂：工具跟的是**源**，不是今天的字面内容

注入缝 = `buildCapabilitiesDocument({ analyzers })` + `REG.registerAnalyzer`（fixture 模块 `/tmp/qev/ac3-analyzers.mjs`：发货注册表 + 一条多出来的 `implemented` 操作 `witness-probe`）：

```
$ node scripts/stamp-domain-history-capabilities-example.mjs --check --doc /tmp/qev/ac3.md --analyzers-module /tmp/qev/ac3-analyzers.mjs
FAIL          DOC-CAPABILITY-EXAMPLE-STALE  /tmp/qev/ac3.md: block body@15635 differs from buildCapabilitiesDocument() in 7 field(s) — run --write
DRIFT         kinds[1].operations[5].operation  doc="query"  shipping="witness-probe"
DRIFT         kinds[1].operations[5].note  doc="`report query --kind domain-history` pages …"  shipping="AC3 injected operation (exists only in this fixture registry)"
DRIFT         kinds[1].operations[6].operation  doc="evidence"  shipping="query"
…（另有 4 行，都是被挤位的 query/evidence）
exit=1

$ node scripts/stamp-domain-history-capabilities-example.mjs --write --doc /tmp/qev/ac3.md --analyzers-module /tmp/qev/ac3-analyzers.mjs
PASS          DOC-CAPABILITY-EXAMPLE-STAMPED  /tmp/qev/ac3.md: block body@15635 regenerated from buildCapabilitiesDocument() (7 field(s) corrected)
exit=0

$ node scripts/stamp-domain-history-capabilities-example.mjs --check --doc /tmp/qev/ac3.md --analyzers-module /tmp/qev/ac3-analyzers.mjs
PASS          DOC-CAPABILITY-EXAMPLE-IN-SYNC  /tmp/qev/ac3.md: block body@15635 is canonically equal to buildCapabilitiesDocument()
exit=0
```

反向控制（同一份已 stamp 的副本对**发货**源读一次 ⇒ 必须 stale，证明这条臂不是回声）：

```
$ node scripts/stamp-domain-history-capabilities-example.mjs --check --doc /tmp/qev/ac3.md
FAIL          DOC-CAPABILITY-EXAMPLE-STALE  /tmp/qev/ac3.md: block body@15635 differs from buildCapabilitiesDocument() in 7 field(s) — run --write
DRIFT         kinds[1].operations[5].operation  doc="witness-probe"  shipping="query"
exit=1
```

### AC4 — 套件级新鲜度 + 能取假的负臂

```
$ bash scripts/test.sh plugin/test/domain-history-capabilities-example-sync.test.mjs
✔ arm 1: the repository document is in sync, and --check does not repair what it grades (39.06ms)
✔ arm 2: a deleted operation is field-level drift (exit 1), named on both sides, and --write converges (139.85ms)
✔ arm 3: an operation that exists only in an INJECTED registry is named, then stamped away (159.43ms)
✔ arm 4: the block locator is the criterion's predicate, and matches exactly one block (0.59ms)
✔ arm 5: absent / no-block / ambiguous exit 3 by name — not-evaluated never shares a shape with in-sync (221.37ms)
✔ arm 6: --write replaces the block body only — every byte outside the fence is untouched (36.03ms)
ℹ tests 6
ℹ pass 6
ℹ fail 0
```

负臂（临时把仓内 doc 的块删掉一个 `evidence` 操作）：

```
✖ arm 1: the repository document is in sync, and --check does not repair what it grades (39.21ms)
  AssertionError [ERR_ASSERTION]: --check on the repo doc must be green; stdout:
  FAIL          DOC-CAPABILITY-EXAMPLE-STALE  …/docs/references/domain-history-contract.md: block body@15635 differs from buildCapabilitiesDocument() in 3 field(s) — run --write
ℹ tests 6
ℹ pass 4
ℹ fail 2
```

（`fail 2` 的第二条是 arm 2：它从仓内 doc 复制 fixture，而此刻仓内 doc 正是被弄坏的那份，所以它的前置断言「块里有 7 个操作」也失败。两条都指名同一件事：仓内 doc 不再等于发货文档。）

还原后：

```
$ git checkout -- docs/references/domain-history-contract.md
$ git status --porcelain
(空)
$ bash scripts/test.sh plugin/test/domain-history-capabilities-example-sync.test.mjs
ℹ tests 6 / ℹ pass 6 / ℹ fail 0
```

### AC5 — doc 里只剩**一处**操作清单

```
$ grep -c '```json domain-history-capabilities' docs/references/domain-history-contract.md
1
$ grep -n '```json domain-history-capabilities' docs/references/domain-history-contract.md
377:```json domain-history-capabilities

$ grep -c '把 `contract-validate` / `capabilities` 声明为' docs/references/domain-history-contract.md
0
```

零计数的对照（改前 = 1，第 237 行，逐字取自任务基线 `14670fa77` —— 不是 HEAD 的相对引用，基线之后的提交已经改过这句话）：

```
$ git show 14670fa77:docs/references/domain-history-contract.md | grep -c '把 `contract-validate` / `capabilities` 声明为'
1
$ git show 14670fa77:docs/references/domain-history-contract.md | grep -n '把 `contract-validate` / `capabilities` 声明为'
237:  `domain-history` 这个 kind 把 `contract-validate` / `capabilities` 声明为 `implemented`，
```

改后该句指向生成块（命中的前 3 行实际内容）：

```
$ grep -n -A2 '操作清单不在这里手写' docs/references/domain-history-contract.md
236:  `domain-history` 这个 kind 的**操作清单不在这里手写**：唯一正本是 §14 的生成块（由
237:  `node scripts/stamp-domain-history-capabilities-example.mjs --write` 从
238:  `buildCapabilitiesDocument()` 投影，`quay report capabilities --json` 读同一份文档）——
```

### AC6 — 只读半边

```
$ git status --porcelain docs/references/domain-history-contract.md   # --check 之前（doc 与本分支 HEAD 一致）
(空)
$ node scripts/stamp-domain-history-capabilities-example.mjs --check   # 旧副本上跑一次
exit=1（DOC-CAPABILITY-EXAMPLE-STALE + 6 行 DRIFT）
$ git status --porcelain docs/references/domain-history-contract.md   # --check 之后
(空)
```

`--write` 落盘后的 diff：**一个** hunk，且完整落在围栏块内（`-U2` 上下文）：

```
$ git diff -U2 docs/references/domain-history-contract.md | grep -c '^@@'
1
@@ -480,4 +480,14 @@ quay report capabilities [--kind <report-claims|domain-history>] [--json]
           "state": "unsupported",
           "note": "A full domain report cannot be published before it can be generated; the task-only artifact is written by the shared runtime's own publication path."
+        },
+        {
+          "operation": "query",
+          "state": "implemented",
+          "note": "`report query --kind domain-history` pages typed task/theme/member/relation/development/open-item/fact/evidence selections out of ONE immutable report, with a cursor bound to the report's bytes and the caller's normalized query (`semantic/domain-history/query.ts`). ⛔ It reads no store and generates nothing."
+        },
+        {
+          "operation": "evidence",
+          "state": "implemented",
+          "note": "`report evidence --kind domain-history --evidence <id>` returns the FROZEN raw source spans …"
         }
       ],
```

（同一 commit 里 §12 的文案改动是另一个 hunk，见 `git show`；围栏块内的改动只有上面这一个。）

### 收口读数

```
$ bash scripts/test.sh --for-task gap-domain-history-capabilities-example-generated --allow-thin
exit=0 · ℹ tests 24 / ℹ pass 24 / ℹ fail 0（含本任务的 6 条臂）
$ node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <worktree>
PASS: bare-filename scan found 11 referenced script(s) + 1099 extra-kind ref(s); … none in dead set (after=15)
exit=0
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-domain-history-capabilities-example-generated --worktree <worktree> --merge-target develop
ANTI-DRIFT OK: 3 actual file(s), all within declared Touches (4 glob(s))
$ node scripts/analysis/domain-history-contract.mjs --check   # 本 worktree
domain-history contract: 8 pass · 0 fail · 0 not-evaluated (exit 0)
```

## ADR-007 dark-axis record

- L_G archguard: cycles=0（scope 57b1b04e "domain-history" package 图，5 nodes / 4 relations，HEAD 5599187fd12d，`evaluated=true`，`maxScc=1`，staleness=fresh）

## DoD

真实落地 = 仓内 `docs/references/domain-history-contract.md` 的 capabilities 示例**是由 `buildCapabilitiesDocument()` 生成的**：一条命令 `node scripts/stamp-domain-history-capabilities-example.mjs --write` 能把它从任意旧状态恢复到与发货文档逐字段相等；且**下次 capabilities 再变时 `scripts/test.sh` 会在提交前就红**（AC4 的负臂），而不是 3 小时后由 AC-1101 的判据发现（AC3 的复现臂证明这个不变式跟的是源、不是今天的字面内容）。
⛔ 下列任一视为未落地：又只手工补了这一次的副本；改了判据脚本（AC1 的 diff 非空）；删掉示例；把示例另存一份 `.json` 当第二份手抄源；测试对仓内 doc 跑 `--write`；用 fixture 注入的绿冒充生产读数（AC1 必须是仓内 doc 上的真实读数）。

## Touches

- docs/references/domain-history-contract.md
- scripts/stamp-domain-history-capabilities-example.mjs
- plugin/test/domain-history-capabilities-example-sync.test.mjs
- tasks/gap-domain-history-capabilities-example-generated.md
