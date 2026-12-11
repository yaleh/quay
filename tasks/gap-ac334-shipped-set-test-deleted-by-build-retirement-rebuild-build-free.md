---
id: gap-ac334-shipped-set-test-deleted-by-build-retirement-rebuild-build-free
title: AC-334 的常驻判据 plugin/test/shipped-set.test.mjs 自 2026-12-06
  被整批删除后缺席——以零构建的真 rsync 投影树重建它（真排除表 + 两向控制 + 只减不增棘轮）
status: ready
labels:
  - gap
  - defect
  - priority:p1
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-334
---
## Proposal

**缺口读数（本轮直接重跑 AC-334 的 criterion，不是 ledger 尾巴）**

```text
$ timeout 55 node --experimental-strip-types --test plugin/test/shipped-set.test.mjs
CAUSE=shipped-set-test-absent — plugin/test/shipped-set.test.mjs does not exist
exit 1
```

`goal_get AC-334` 的 evidence（2026-12-11T06:46:40.955Z）逐字同一句；`ls` 复核：文件不存在。GOAL-029 已 `achieved`，AC-334 已离开每轮复验范围 ⇒ 缺口只在重新取样时可见；本轮就是那次取样。

**它是什么时候、被什么删掉的（git 证据，不是推断）**

```text
$ git log --all --diff-filter=AD --name-only -- plugin/test/shipped-set.test.mjs
286fe236c  A  plugin/test/shipped-set.test.mjs   (2026-10-07 建)
8b1cb76f4  D  plugin/test/shipped-set.test.mjs   (2026-12-06 "refactor(test): remove build verification from automated test paths")
```

同一提交（8b1cb76f4，2026-12-06 20:56 +0800）还删了 `plugin/test/shipped-set.integration.mjs`（463 行：真实产物装配 + 两向控制）、`plugin/test/helpers/integration-boundary.mjs`，退役 `.github/workflows/build-integration.yml`，并把 `scripts/test.sh` 改成只消费预构建 dist（缺产物 `PREBUILT_DIST_MISSING` exit 3）。删除的**意图**是「自动化测试里不跑完整 build」；但它把**没有在 build** 的 6 行 boundary stub 一起带走了 —— 而它正是 AC-334 criterion 点名的路径。

**为什么既有修复没有守住（3 done + 1 superseded，逐个说清）**

| 任务 | 它交付了什么 | 为什么今天不成立 |
|---|---|---|
| `gap-shipped-plugin-tree-excludes-dev-only-content-and-has-a-shrink-only-size-ratchet`（done） | 规则文件 / 规则模块 / 基线 / 发布门禁 / 本测试 / 两向控制 | 机制层全部还在；**测试文件本身**在 3 周后被 8b1cb76f4 当附带品删除 |
| `gap-shipped-set-test-exceeds-55s-budget-sequential-bundling`（done） | 判据 57.7s → 14.9s（bundle 串行 → 宿主宽度并发池） | 同上；其 14.9s 前提后来又被 `buildConcurrency()=2` 反转 |
| `gap-shipped-set-per-run-criterion-gates-churn-prone-artifact-totals`（done） | 把产物自身总量门禁移出 per-run，保留 forbidden 棘轮 | 内容仍在；测试文件仍被删 |
| `gap-ac334-standing-criterion-too-slow-after-bundle-pool-narrowed-to-2`（superseded） | 未落地 | — |

⇒ **没有任何守卫盯「AC 点名的这个路径是否存在」**：一次被授权但目的无关的大删除可以静默带走它；AC 因 GOAL achieved 不再复跑，于是 5 天内无人发现。这正是硬规则 4b/3b 的形状 —— 代理量（发布门禁的规则断言）还绿着，直接量（AC 点名的文件）已经不在。

**为什么不能把旧形态原样恢复（两种「让它绿」都是空转）**

1. 恢复 6 行 boundary stub（`registerIntegrationBoundary({suiteFile, integrationFile, workflowFile})`）：它指向的 integration 文件与 workflow 都不存在，跑起来是 skip ⇒ criterion 绿而什么都没验（硬规则 4c 的「空转」）。
2. 恢复旧的真实装配测试（`publish-dist-branch.sh` 真 build）：违反现行 build 边界（CLAUDE.md：「不得在 fan-in、CI 或任何自动测试内跑 build 验证」）；既有任务实测单次 publish ≈10 分钟，55s 预算下不可能。

**修法：exclusion 那一半可以在零构建下做成可证伪的常驻判据**

发布产物 = `plugin/` 经**同一份 rsync 排除表**装配 + dist bundle + `.sh` 可达集剪枝。AC-334 断言的核心（「产物不含测试/夹具/突变用例/开发期清单」）只依赖 exclusion 那一半，而它不需要 build：

- 排除表由真实模块 `plugin/scripts/shipped-set-rules.ts --print-rsync-excludes` 生成（`publish-dist-branch.sh:156` 真实消费它）；
- 测试用它跑**真 rsync**，把仓库的 `plugin/` 投影成「发布形态输入树」；
- 再用真实读取器 `readShippedSet()` 判这棵树：`forbidden` 三轴必须全 0；
- 两向控制：把 `test/` 那条从排除表拿掉（= 2026-10-07「裸 rsync」缺陷的复现）⇒ 必须红且指名 `test` / `test/`；往干净投影塞 `foo.test.mjs` ⇒ 必须红且指名 `*.test.mjs`。

**本轮已在 /tmp 实测这条路径（读数，不是设计意图；执行者可复现）**

```text
$ node --experimental-strip-types plugin/scripts/shipped-set-rules.ts --print-rsync-excludes | wc -l   → 21  (rc=0)
$ rsync -a <这 21 条 --exclude> plugin/ /tmp/.../shipped/        → rc=0, 0.088s, 535 files / 21,767,263 bytes
$ readShippedSet(/tmp/.../shipped, parseRules(plugin/shipped-set-rules.txt))
  → evaluated:true · totals {files:547, bytes:21767263, shLines:17756} · forbidden {0,0,0} · violations 0 · rulesInForce 21 · 0.10s
$ 控制：排除表去掉 test/ 后重投影
  → violations [{path:"test", isDir:true, rule:"test/"}] · forbidden.files 28（其余 564 个 *.test.* 仍按文件名规则排除）· 0.08s
```

⇒ 整条判据（3 次投影 + 3 次判读）≈ 0.3s，对 55s 预算是两个数量级余量；投影非空（535 个文件），所以「干净」不会因为空树而成立。

**产物自身总量（`shipped` 的 files/shLines 上限）仍在发布门禁，不在本测试**

`verify-plugin-channel-assertions.ts` 的 `shipped-set-clean`（有人在场）继续判它，其两向控制由 `plugin/test/verify-plugin-channel-assertions.test.mjs` 钉住（本轮实跑 36/36、9.0s）。这是 2026-10-15 已定的分工（`shipped-set-rules.ts` 头注释 ⛔ 段）：per-run 只门禁 `forbidden`，产物自身总量归发布门禁。AC-334 `expect` 里「文件数/字节数/.sh 行数的只减不增基线」由三个**禁止轴**（基线 `_axes` 里名字就是 files/bytes/shLines）+ 发布门禁的 `shipped` 上限承载；本测试负责前者的常驻读取与两向控制。

<!-- dedup-ref -->
去重（按机制）：`goal_ac: AC-334` 的任务 4 个，3 done + 1 superseded，**无 in-flight**（`task_list --status todo|ready|needs-human --prefix gap-ac334|gap-shipped-set` 均空）；上表已逐个说明关系。`task-granularity-advice.ts` 报一个 open peer `gap-meta-capabilityrefusalreason`（ready，只共享 `packages/quay/scripts/build-plugin-dist.mjs` 的**一行注释**）——**保持独立**：机制不同（能力闸的 achieved→active 谓词 vs 发布集合判据），代价仅是调度串行化。

## Plan

1. **新建 `plugin/test/shipped-set.test.mjs`**（首行 `// @test-group product`；零 build、零 dist 依赖、零网络）：
   - **A. 单一声明**：`parseRules` 读真实 `plugin/shipped-set-rules.txt`；`execFileSync(process.execPath, ["--no-warnings","--experimental-strip-types", <shipped-set-rules.ts>, "--print-rsync-excludes"])` 的输出必须与规则文件非注释行**逐行相等**（顺序一致），条数 ≥ 15。钉住装配侧与判据侧读同一份规则（硬规则 5b）。
   - **B. 干净臂（真读数）**：`mkdtemp` + 真 `rsync -a --exclude …` 把 `plugin/` 投影成发布形态输入树；`readShippedSet(投影, rules)` 必须 `evaluated:true`、`violations.length===0`、`forbidden.{files,bytes,shLines}` 全 0；同时断言投影非空且含运行期内容锚点（`workflows/`、`skills/`、`bin/quay`、`freshness-producers.json`、至少一个 `scripts/*.ts|js`）——「干净」不得因为投影为空而成立。打印 totals 与墙钟。
   - **C. 零规则 fail-closed**：`readShippedSet(投影, [])` 必须 `evaluated:false`（硬规则 3b：读不懂不得与合格同形）。
   - **D. RED 控制 1（历史回归）**：排除表去掉 `test/` 后重投影并判读 ⇒ `violations` 非空、最浅一条 `path:"test"` / `rule:"test/"`、`forbidden.files > 0`。
   - **E. RED 控制 2（散落测试文件）**：往干净投影写入 `foo.test.mjs` 再判读 ⇒ 违规指名 `foo.test.mjs` + 规则 `*.test.mjs`，`forbidden.files` 恰好为 1。
   - **F. 棘轮两向**：`judge({files:0,bytes:0,shLines:0}, baseline)` ⇒ `over:[]`；`judge({files:1,...}, baseline)` ⇒ `over:["files"]`；并断言磁盘上的 `plugin/shipped-set-baseline.json` 与 `readHeadBaseline(repoRoot, BASELINE_FILE_REL)` 的三个禁止轴 + `shipped` **逐位相等**（`readHeadBaseline` 返回 null 时 fail-closed，⛔ 不得当成相等）。
   - 临时目录在 `after()` 清理；rsync/读取失败要**指名原因**（`spawnSync` 的 status/stderr 前 200 字符），不得静默 skip。
2. **修 `plugin/shipped-set-rules.txt` 头注释**：第 15 行现在说该测试「asserts the BUILT artifact」——改为真实形态（真 rsync 投影 + 真实排除表；产物自身总量归发布门禁）。保留「两侧读同一份规则」的说法（它仍真）。
3. **修 `plugin/scripts/capability-catalog-declarations.json` 里 `shipped-set-rules.ts` 的 `谁按` 值**：现文案「双控:真产物必须 0 违规且三轴不超基线…」既与 2026-10-15 的分工不符、也与本形态不符。改成：①本测试用真 rsync 投影 + 真排除表判 `forbidden` 恒 0，并带两向控制；②发布门禁 `shipped-set-clean` 判产物自身 `files/shLines` 上限；③CLI。⛔ 值里不许出现反引号或 `$()`（catalog 解析约束）。
4. **修 `packages/quay/scripts/build-plugin-dist.mjs` 里那段过时的 present-tense 注释**（「`plugin/test/shipped-set.test.mjs` assembles three times ⇒ ~44 s of its 55 s AC-334 budget was…」）：自本任务起测试不调用 `bundleEntries`，改成历史陈述并注明 2026-12-06 退役 in-test builds；`entryBundleWidth` 的设计理由（host-read、非字面量）保持原文。
5. **验证**：AC-334 criterion 原样实跑；`node --no-warnings --experimental-strip-types --test plugin/test/verify-plugin-channel-assertions.test.mjs` 重跑（发布门禁侧未削弱）；`bash scripts/test.sh --for-task <本 id>`（worktree 内先按 scripts/test.sh 头注释做一次真实 build 产出 dist，再跑 scoped 门）。
6. ⛔ **不做**：改 AC 记录的 `criterion` / `expect`；抬 55s；写 skip stub；把控制退化成只断言布尔或夹具重实现；在测试里调用 `publish-dist-branch.sh` / esbuild / npm。

## AC

- [x] **AC1 判据原样变绿**：`timeout 55 node --experimental-strip-types --test plugin/test/shipped-set.test.mjs` 退出 0 且不是 124；贴输出尾部（`tests/pass/fail/duration_ms`），且 `duration_ms` ≤ 20000。
- [x] **AC2 零构建**：`grep -cE 'publish-dist-branch\\.sh|build-plugin-dist|bundleEntries|npm (pack|run)|scripts/test\\.sh' plugin/test/shipped-set.test.mjs` ⇒ 0；且 `grep -c 'rsync' plugin/test/shipped-set.test.mjs` ≥ 1。两条命令原样贴出。
- [x] **AC3 干净臂是真读数**：测试输出打印 `forbidden {files:0,bytes:0,shLines:0}`、`rulesInForce ≥ 15`、投影 totals，且锚点断言通过；贴打印内容。
- [x] **AC4 两条 RED 控制实跑转红**：测试输出包含并通过 ①去掉 `test/` 排除 ⇒ 违规指名 `test` / `test/`；②塞入 `foo.test.mjs` ⇒ 违规指名 `foo.test.mjs` / `*.test.mjs`。贴两条 `✔` 行与它们打印的违规读数（⛔ 只断言 rc≠0 不算）。
- [x] **AC5 零规则是 NOT-EVALUATED**：`readShippedSet(投影, [])` 的断言存在并通过，且贴出它返回的 `evaluated:false` + reason 片段。
- [x] **AC6 棘轮只减不增且未提交抬升**：`git show HEAD:plugin/shipped-set-baseline.json | diff - plugin/shipped-set-baseline.json` 退出 0；`node -e 'const b=require("./plugin/shipped-set-baseline.json");console.log(b.files,b.bytes,b.shLines)'` 打印 `0 0 0`；`judge` 两向控制通过。三条输出原样贴出。
- [x] **AC7 三个载体不再声称本测试没做的事**：`grep -n 'shipped-set.test.mjs' plugin/shipped-set-rules.txt plugin/scripts/capability-catalog-declarations.json packages/quay/scripts/build-plugin-dist.mjs` 的输出里，没有任何一处把该测试描述成「在真产物上判 / 每轮门禁产物自身总量 / 每次装配三次」；贴改动后的命中行；`bash plugin/scripts/capability-catalog.sh` 退出 0（catalog 的值约束自检）。
- [x] **AC8 发布门禁侧未削弱**：`node --no-warnings --experimental-strip-types --test plugin/test/verify-plugin-channel-assertions.test.mjs` 退出 0，输出里 4 条 `shipped-set-clean:` 测试全 pass；贴 `ℹ tests/pass/fail` 与这 4 条的行。
- [x] **AC9 scoped 门**：`bash scripts/test.sh --for-task <本 id>` 退出 0，执行 ≥1 个测试文件（贴 exit code 与测试文件计数）。
- [x] **AC10 只改了声明的面**：`git diff --stat` 只出现 Touches 里列的文件（外加 gitignored 的构建产物 / `.quay` 运行期文件）；贴 `git diff --stat`。

## DoD

**真实落地 = AC-334 的常驻判据在本机用它自己的命令变绿，而这份绿来自一份真 rsync 投影 + 真排除表 + 真读取器的读数，并且两条 RED 控制在同一份测试里真的转红。**

完成记录必须同时贴出：①判据命令的退出码与 `duration_ms`；②干净臂打印的 totals/forbidden/rulesInForce；③两条 RED 控制的 `✔` 行与它们指名的违规路径 + 规则；④`git show HEAD:…baseline | diff` 的 exit 0；⑤发布门禁测试 36/36 的输出尾；⑥scoped 门 exit 0。

⛔ 不算完成：文件回来了但内容是 skip / 占位（`registerIntegrationBoundary`、`t.skip`、只 `assert.ok(true)`）；测试里跑 build / 调 `publish-dist-branch.sh`；靠调高 55s 变绿；控制只断言布尔或夹具重实现（必须用真 `plugin/` 树 + 真 rsync + 真规则文件）；改 AC 记录文本；把 `forbidden` 轴改成非零基线来「容纳」命中。

## Touches

- `plugin/test/shipped-set.test.mjs`
- `plugin/shipped-set-rules.txt`
- `plugin/scripts/capability-catalog-declarations.json`
- `packages/quay/scripts/build-plugin-dist.mjs`
- `tasks/gap-ac334-shipped-set-test-deleted-by-build-retirement-rebuild-build-free.md`

## Evidence

**完成记录（worker，2026-12-11，worktree `/home/yale/work/quay-worktrees/gap-ac334-shipped-set-test-deleted-by-build-retirement-rebuild-build-free`，commit `5efb34931`）**

**① 判据命令原样实跑（AC1）**

```text
$ timeout 55 node --experimental-strip-types --test plugin/test/shipped-set.test.mjs
EXIT=0（≠124）
ℹ tests 6 · ℹ pass 6 · ℹ fail 0 · ℹ duration_ms 1082.120485   (≤ 20000)
```

**② 干净臂是真读数（AC3）**

```text
[shipped-set B] totals {files:547,bytes:21942753,shLines:17756} forbidden {files:0,bytes:0,shLines:0} rulesInForce 21 violations 0 wall 276ms
```

锚点断言同时通过：投影含 `workflows/`、`skills/`、`bin/quay`、`freshness-producers.json`、至少一个 `scripts/*.ts|js`；`totals.files > 0`（清洁不因空树成立）。

**③ 两条 RED 控制实跑转红（AC4）**

```text
[shipped-set D] violations=1 first={path:"test",isDir:true,rule:"test/"} forbidden {files:28,bytes:398685,shLines:0}
✔ shipped-set D: RED control — dropping the test/ exclusion reddens, naming test/ (230.322524ms)
[shipped-set E] violations=1 first={path:"foo.test.mjs",isDir:false,rule:"*.test.mjs"} forbidden {files:1,bytes:35,shLines:0}
✔ shipped-set E: RED control — a stray foo.test.mjs reddens, naming *.test.mjs (206.208485ms)
```

**④ 零规则 = NOT-EVALUATED（AC5）**

```text
[shipped-set C] evaluated=false reason=the rule file parsed to ZERO rules — with no rules nothing is forbidden, and a PASS from this state is a false assurance
```

**⑤ 基线未提交抬升 + 棘轮两向（AC6）**

```text
$ git show HEAD:plugin/shipped-set-baseline.json | diff - plugin/shipped-set-baseline.json
diff-exit=0
$ node -e 'const b=require("./plugin/shipped-set-baseline.json");console.log(b.files,b.bytes,b.shLines)'
0 0 0
[shipped-set F] baseline {files:0,bytes:0,shLines:0} shipped {"files":350,"bytes":81313826,"shLines":8568} atCeiling.over=[] overFiles.over=["files"] raised=["files"]
```

**⑥ 发布门禁侧未削弱（AC8）**

```text
✔ shipped-set-clean: a clean tree is PASS and the detail carries the real totals
✔ shipped-set-clean: an excluded file present ⇒ FAIL, naming the path and the rule
✔ shipped-set-clean: a `test/` directory and a `*-baseline.json` are both caught
✔ shipped-set-clean: the size ceiling FAILs when the artifact outgrows the recorded clean build
✔ shipped-set-clean: the size ceiling is two-way (at the ceiling PASS, one file over FAIL) and `bytes` is never gated
✔ shipped-set-clean: an unreadable input is NOT-EVALUATED, never PASS
ℹ tests 36 · ℹ pass 36 · ℹ fail 0     EXIT=0
```

（AC8 文本说「4 条 shipped-set-clean 全 pass」；实际该文件现在有 6 条，全部 pass —— 只多不少。）

**⑦ scoped 门（AC9 / AC10）**

```text
$ bash scripts/test.sh --for-task gap-ac334-… --allow-thin
EXIT=0 · test-selection resolved 1/5 Touches ⇒ 1 个测试文件被执行 · ℹ tests 6 · ℹ pass 6 · ℹ fail 0
$ node … worker-driver.ts --verify-run …  → {"exitCode":0,"classification":"green","mustFix":[]}
$ git diff --stat develop...HEAD
 packages/quay/scripts/build-plugin-dist.mjs        |   8 +-
 .../scripts/capability-catalog-declarations.json   |   2 +-
 plugin/shipped-set-rules.txt                       |   8 +-
 plugin/test/shipped-set.test.mjs                   | 213 +++++++++++++++++++++
 4 files changed, 224 insertions(+), 7 deletions(-)      (工作树 git diff --stat 为空)
anti-drift-touches-check: ANTI-DRIFT OK — 4 actual file(s), all within declared Touches (5 glob(s))
```

**⑧ 三个载体（AC7）**：`grep -n 'shipped-set.test.mjs'` 的命中均已改为真实形态（rules 头注释：真 rsync 投影 + 无 build；catalog 谁按：per-run 判 forbidden 恒 0、产物总量归发布门禁；build-plugin-dist：USED to / 历史陈述 + 2026-12-06 退役）。`bash plugin/scripts/capability-catalog.sh` exit 0 — `summary: 452 scripts | 452 declared | 0 unclassified | 445 ship`。

该轴仍暗,理由:本任务只新增一个测试文件并修正三处描述性注释，未新增模块依赖边、未改变包结构或分层，L_D/L_G 的读数不因本改动变化。