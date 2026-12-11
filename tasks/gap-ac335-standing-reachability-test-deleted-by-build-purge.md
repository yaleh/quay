---
id: gap-ac335-standing-reachability-test-deleted-by-build-purge
title: AC-335 的常驻判据随 2026-12-06「测试不跑构建」错误删除：以零构建、源侧派生 + 装配面位置锚定重建
  plugin/test/shipped-shell-reachability.test.mjs（≤55s）
status: ready
labels:
  - gap
  - defect
  - priority:p1
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-335
---
## Proposal

AC-335 的常驻判据此刻为假：2026-12-11T06:46:43.863Z 的 gate 读数是 `CAUSE=shell-reachability-test-absent`；`git cat-file -e <ref>:plugin/test/shipped-shell-reachability.test.mjs` 在 `author`、`develop`、`master` 三处都确认该文件不存在，`ls plugin/test/` 里也没有它。

**为什么上一次修复没有守住。** 原任务（`tasks/gap-shipped-shell-limited-to-runtime-reachable-set-and-delivery-verify-tools-leave-the-artifact.md`，status `done`）落地时留下的 `test.mjs` 只有 6 行，是一个把判据转交给 `plugin/test/shipped-shell-reachability.integration.mjs` 的 default-suite boundary stub；2026-12-06 的 `8b1cb76f4`（`refactor(test): remove build verification from automated test paths`，正本 `tasks/gap-default-suite-excludes-real-builds.md`）按新政策把 13 个 `*.integration.mjs` 及其默认套件 boundary stub 一并删除，这一对文件就在其中（`git show --stat 8b1cb76f4` 同时列出 `integration.mjs` 388 行删除与 `test.mjs` 6 行删除）。所以那个 `done` 并不代表保证还在：它测的对象已被政策性地移走了，而删文件的提交与删判据的提交是同一个，没人回头补上替代测量。

**为什么不能原样恢复。** 被删的 integration 测试在测试进程内跑真实 `plugin/scripts/publish-dist-branch.sh` 组装产物；其 bundling 步骤在 2026-12-04 bundle 池收窄到 `buildConcurrency()=2` 后实测单次 publish ≈10 分钟（`tasks/gap-ac334-standing-criterion-too-slow-after-bundle-pool-narrowed-to-2.md`）。原样恢复既过不了 55s 预算，也违反「自动化测试路径不跑任何完整 build」的政策。

**保证本身仍然存在，只是缺常驻测量。** 发布门禁 `plugin/scripts/verify-plugin-channel-assertions.ts` 的 `shipped-shell-reachable`（`judgeShippedShellReachable` → `judgeShellReachability`）仍在已安装树上做直接读数，所以这条保证仍是仓库的意图；缺的是每个判据轮次都能跑的那一半。本任务用零构建方式把它重建，而不是把发布门禁搬回测试进程。

**修法（零构建、源侧派生 + 装配面按位置绑定）。**

① `plugin/test/shipped-shell-reachability.test.mjs`（新建，首行 `// @test-group product`）调用真实的 `deriveReachability(repoRoot)`、`parseRules` 与 `candidateShells(repoRoot, rules)`（均从 `plugin/scripts/shipped-shell-reachability.ts` / `plugin/scripts/shipped-set-rules.ts` 直接 import，不复制实现），断言 `reading.evaluated === true`、`reading.reachable.length > 0`，且**规则放行的每个 `.sh` 都在 `reading.reachable` 里**。这不是更弱的代理：装配侧产物的 `.sh` 集合 = 规则放行集合 − `--print-excludes` 派生的 `reading.unreachable`（`shippedShellExcludes(reading) === reading.unreachable`），而 `reachable ⊆ candidates`（`resolveRef` 只解析到候选名），所以「产物里每个 `.sh` 都可达」与「候选集合里没有不可达项」是同一命题，无需真的 bundling。今日实测 `deriveReachability` 0.34s。

② 把①与产物绑死的是装配面本身，测试必须**按位置**（不是按散文提及）检查 `plugin/scripts/publish-dist-branch.sh`：`SHELL_EXCLUDES=` 赋值行内必须出现 `shipped-shell-reachability.ts` 与 `--print-excludes`；后置删除行必须对每个条目 `rm -f "${WORK}/${_ex}"`，条目缺席时 fail-closed（`the derived list and the tree disagree`）。该检查要双程：对真文件判 PASS，对「删掉删除行」的临时副本判 FAIL 并点名缺的是哪一行；只对真文件断言一次的 pin 只是散文。

③ 两个点名工具：`scripts/verify-deliver-coldstart.sh`、`scripts/develop-deliver-tgz.sh` 必须在 `UNSHIPPED_BY_DECISION` 里、不在 `reading.reachable` 里、并出现在 `shippedShellExcludes(reading)` 里。附反向控制：`deriveReachability(root, { unshippedByDecision: {} })` 会让两者都重新变成 reachable（今日实测两者的 unreachableReasons 都是 `REACHED by a root, but unshipped by decision`），证明决策表确实是拦下它们的那一层，而不是「本来就没人引用」。

④ catalog 根控制：从 `capability-catalog-declarations.json` 的 `QUESTION` 里探一个「只经 catalog 才可达」的 `.sh`（今日实测 30 个，如移除 `claim-task.sh` 会让 `scripts/claim-task.sh` 由 reachable 移入 unreachable），把它从 `deriveReachability` 的 `catalog.basenames` override 里去掉，断言**精确路径**由 reachable 移入 unreachable；断言的是哪条路径移动了，不是「读数变了」。一个都探不到时输出 `NOT-EVALUATED` + 具名原因（catalog 根不再承重，这本身该红，⛔ 不能伪装成通过，硬规则 3b）。

⑤ 红控制都断言读数而非布尔：临时 artifact 目录里放 `scripts/orphan-tool.sh` ⇒ `judgeShellReachability` 返回 FAIL 且 detail 点名该路径；把 `scripts/verify-deliver-coldstart.sh` 放回临时 artifact ⇒ FAIL 点名它。

⑥ 真产物臂（不参与默认判据）：`QUAY_E2E_KERNEL_DIR` 存在时对它跑 `judgeShellReachability` 并要求 PASS（CI 的 driver-restart gate 与人工演练会提供真实 layout）；缺失时打印 `not-evaluated` 的具名原因与发布门禁指针，⛔ 不与 PASS 同形。

**实现陷阱（本仓库已踩过，写进测试注释与实现）：** 新测试的注释与正文**不要提及 `scripts/test.sh`**——`suite-bucket-reattr-ratchet` 会因一句顺带提及把文件判成非纯 S 并让作用域门变红（`tasks/gap-suite-bucket-reattr-ratchet-*` 一族的教训；改为 `bash scripts/test.sh --for-task …` 只出现在任务体与完成记录里）。测试不得在仓库工作树里写文件：临时 artifact 一律在 `fs.mkdtempSync(os.tmpdir())` 下建、`after()` 清理。

<!-- dedup-ref -->
去重：同机制的上一任务 `gap-shipped-shell-limited-to-runtime-reachable-set-and-delivery-verify-tools-leave-the-artifact` 已 `done`，但它交付的测试对象已被 `8b1cb76f4` 删除——按「done 不是重复、是证据表明上一次修复没守住」的规则重新立案。AC-334 侧的同族测试（`plugin/test/shipped-set.test.mjs`）也在同一次删除中消失，那是另一条判据、另一个任务，本任务不处理。

## AC

- [x] `plugin/test/shipped-shell-reachability.test.mjs` 存在，且 AC-335 的判据原样实跑退出 0：`timeout 55 node --experimental-strip-types --test plugin/test/shipped-shell-reachability.test.mjs`；完成记录贴出 `time` 读数（目标 <10s，硬顶 55s）与测试自身的 `# pass` 计数。
- [x] 判据是零构建的源侧不变量：测试从真实检出调用 `deriveReachability(repoRoot)` + `candidateShells(repoRoot, parseRules(...))`，断言 `reading.evaluated === true`、`reading.reachable.length > 0`、且候选集合中不存在不在 `reading.reachable` 里的条目；完成记录贴出 `reachable / unreachable / rootFiles / rulesInForce` 四个数字。
- [x] 装配面按位置绑定且有双程控制：测试读取真实的 `plugin/scripts/publish-dist-branch.sh`，要求 `SHELL_EXCLUDES=` 行内出现 `shipped-shell-reachability.ts` 与 `--print-excludes`，且后置删除行出现 `rm -f "${WORK}/${_ex}"`；对真文件判 PASS，对删掉删除行的临时副本判 FAIL 并点名。完成记录贴两段判定输出。
- [x] 两个点名工具出局且决策层承重：`scripts/verify-deliver-coldstart.sh`、`scripts/develop-deliver-tgz.sh` ∈ `UNSHIPPED_BY_DECISION`、∉ `reading.reachable`、∈ `shippedShellExcludes(reading)`；反向控制 `deriveReachability(root, { unshippedByDecision: {} })` 让两者都变成 reachable（贴出该读数）。
- [x] catalog 根控制实跑：从 `QUESTION` 里探出至少一个「只经 catalog 可达」的 `.sh`，移除后断言精确路径由 reachable 移入 unreachable；探不到时输出 `NOT-EVALUATED` + 具名原因并让测试红（贴出实跑输出）。
- [x] 红控制断言读数：临时 artifact 内的 `scripts/orphan-tool.sh` 与放回的 `scripts/verify-deliver-coldstart.sh` 都使 `judgeShellReachability` 返回 `FAIL`，且 `detail` 分别点名对应路径（贴出两段 detail）。
- [x] 真产物臂三值化：`QUAY_E2E_KERNEL_DIR` 缺失时该臂输出 `not-evaluated` + 具名原因（不与 PASS 同形），存在时对该 layout 判 PASS；两种状态各贴一次实跑输出。
- [x] 测试进默认套件且作用域门绿：新文件带 `// @test-group product`，`bash scripts/test.sh --for-task gap-ac335-standing-reachability-test-deleted-by-build-purge` 退出 0 且执行 ≥1 个测试文件。
- [x] 判据命令三次连续实跑均退出 0（无 flake），三次耗时一起贴进完成记录。

## DoD

真实落地：`plugin/test/shipped-shell-reachability.test.mjs` 进入 `develop` 并被默认套件拾取；AC-335 的判据命令在合并后的树上连续三次退出 0，goal-driver 下一轮把 AC-335 的 ledger 尾部翻成 pass（`node --experimental-strip-types packages/quay/bin/quay.ts goal show AC-335 --json` 的 `evidence.verdict` = `pass`）。完成记录必须包含：改前（`CAUSE=shell-reachability-test-absent`）与改后的判据读数、四次红/反向控制的实际输出（orphan、放回的交付工具、空决策表、catalog 根）、装配面 pin 的两段判定、真产物臂的 `not-evaluated`/PASS 两种状态，以及新测试的实测耗时。只让 fixture 绿不算完成：本判据必须读真实检出与真实 `publish-dist-branch.sh`，不得用 fixture 重实现装配。

## Touches

- `plugin/test/shipped-shell-reachability.test.mjs`
- `plugin/scripts/shipped-shell-reachability.ts`
- `tasks/gap-ac335-standing-reachability-test-deleted-by-build-purge.md`

## ADR-007 dark-axis record

- 该轴仍暗,理由:本任务只新增一个零构建测试机件（一个测试文件），未改变 plugin/ 的模块依赖结构或包边界；L_D/L_G 无新增读数。

## 完成记录（2026-12-11）

**改前**（author/develop/master）：`git cat-file -e develop:plugin/test/shipped-shell-reachability.test.mjs` ⇒ rc=128（路径不在 develop 中）；AC-335 判据读数 `CAUSE=shell-reachability-test-absent`。

**改后判据**（合并 `develop` 后的任务工作树，连续三次；命令 `timeout 55 node --experimental-strip-types --test plugin/test/shipped-shell-reachability.test.mjs`）：run#1 exit=0 wall=0.91s pass=8 · run#2 exit=0 wall=0.89s pass=8 · run#3 exit=0 wall=0.89s pass=8。

实现：新增 `plugin/test/shipped-shell-reachability.test.mjs`（320 行，首行 `// @test-group product`），直接 import 真实检出的 `deriveReachability` / `candidateShells` / `parseRules` / `shippedShellExcludes` / `judgeShellReachability`；零构建、无 bundling、无 publish，临时 artifact 一律在 `makeTmpDir` 下建并自动清理。

- **AC2 源侧不变量**：`reachable=82 unreachable=9 rootFiles=250 rulesInForce=21 (candidates=91, artifactSide=82)`；`candidates − excludes === reachable`，partition residual=0。
- **AC3 装配面 pin 两段**：
  - 真文件 PASS：`SHELL_EXCLUDES= at line 180 invokes shipped-shell-reachability.ts --print-excludes; prune at line 290`
  - 删掉删除行的临时副本 FAIL：`the post-build prune line is absent (expected rm -f "${WORK}/${_ex}" with "the derived list and the tree disagree")`
- **AC4 决策层**：两工具 ∈ `UNSHIPPED_BY_DECISION`、∉ `reachable`、∈ `shippedShellExcludes`；反向控制 `empty table ⇒ reachable scripts/verify-deliver-coldstart.sh=true scripts/develop-deliver-tgz.sh=true (reachable 85)`。
- **AC5 catalog 根**：`removed agy-mcp-sync.sh from QUESTION ⇒ scripts/agy-mcp-sync.sh reachable→unreachable (reason: no executing reference from any root (无引用))`（实测 30 个只经 catalog 可达的候选）。
- **AC6 红控制 detail**：
  - `1 .sh file(s) in the artifact no runtime surface reaches: scripts/orphan-tool.sh — the assembly step shipped tooling nothing executes (plugin/scripts/publish-dist-branch.sh + plugin/scripts/shipped-shell-reachability.ts)`
  - `1 .sh file(s) in the artifact no runtime surface reaches: scripts/verify-deliver-coldstart.sh — the assembly step shipped tooling nothing executes (plugin/scripts/publish-dist-branch.sh + plugin/scripts/shipped-shell-reachability.ts)`
- **AC7 真产物臂**：缺失时 `real-artifact arm: not-evaluated — QUAY_E2E_KERNEL_DIR is unset — no published plugin layout was supplied...`（不与 PASS 同形）；存在时 `QUAY_E2E_KERNEL_DIR=/data/home/yale/work/quay-worktrees/artifact-shipped-set-3634668` ⇒ `real-artifact arm: PASS — all 78 artifact .sh file(s) are reachable from the runtime roots (82 reachable, 250 root file(s) read)`。
- **AC8 作用域门**：`bash scripts/test.sh --for-task gap-ac335-standing-reachability-test-deleted-by-build-purge --allow-thin` 退出 0（WALL=33.14s），选中并执行 `plugin/test/shipped-shell-reachability.test.mjs`（8 tests / 8 pass）。

DoD 落地：文件随 fan-in 进入 `develop` 并由默认套件拾取；AC-335 的 ledger 由 goal-driver 下一轮判据实跑翻转（外部事件，`not-evaluated` 不与 pass 同形）。