---
id: gap-routine-semantic-dedup-scan-git-spawn-helper-nine-files
title: "semantic-dedup-scan: plugin and core git-runner.ts are byte-identical
  spawnSync wrappers, while seven other files re-fold git with different
  contracts (throw vs exit-1, raw execFil"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
plugin and core git-runner.ts are byte-identical spawnSync wrappers, while seven other files re-fold git with different contracts (throw vs exit-1, raw execFileSync with 1 GiB buffer, one omits core.quotepath).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797766620698` · ts `2026-12-20T11:37:00.698Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|git-spawn-helper-nine-files`
- 观测符号：`git`
- 涉及文件：
- `plugin/scripts/defect-latency-pair.ts:143`
- `plugin/scripts/dev-stats-collect.ts:114`
- `plugin/scripts/direct-to-develop-bypass-check.ts:982`
- `plugin/scripts/execution-throughput-profile.ts:474`
- `plugin/scripts/gate-script-base.ts:1172`
- `plugin/scripts/git-runner.ts:83`
- `plugin/scripts/phase-declare.ts:196`
- `packages/quay/src/core/git-runner.ts:52`
- `packages/quay/src/domain/control-state.ts:167`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|git-spawn-helper-nine-files` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-20T11:37:00.698Z

## Disposition

**结论：修掉（converged）。⛔ 不是「已注意到」，也不是「已有机制在管」。**

先复核 finding 的两条构造性陈述（硬规则 2：按位置读，不按关键词）：

- **「plugin 与 core git-runner.ts 是 byte-identical」不成立。** 逐字 `diff`：plugin 版本 9 个 export（`git` + `Ran`
  + `GitRunOptions` + `nonEmptyLines` + `revParseSha` + `headExists` + `showFile` + `ancestry` +
  `enumerateReleaseRefs`），Core 版本 1 个（`git`）。共享的只是**那一行 `spawnSync("git", ["-C", …, "-c",
  core.quotepath=false, …])`**，而这是**声明的跨层镜像**（Core 不能 import vendored 的 plugin 树），已有
  `plugin/test/git-runner.test.mjs` 的镜像守卫钉住两边都关 quotepath、都把 never-ran 保持为 `status: -1`。
  ⇒ 不是要合并的重复，是**已声明的边界**（同 `core/ancestry.ts`）。
- **「seven other files re-fold git」部分成立：五个已只是折叠，两个仍真的自起 git。**
  1. `defect-latency-pair` / `dev-stats-collect` / `direct-to-develop-bypass-check` / `gate-script-base` /
     `phase-declare`：`git-wrapper-eight-contracts`（runId `semantic-dedup-scan-1796827307783`）已把它们收敛到
     共享 runner —— 本地只剩各自的**折叠**（throw / allowEmpty / `{ok,error}`）。折叠故意留在调用点：fail-open
     （`already-merged`）与 fail-closed（分支变更）的方向因调用方而异，下沉进库会让库替所有调用方选一种失败语义。
  2. `plugin/scripts/execution-throughput-profile.ts:474`：**真的仍在自起 git** —— raw
     `execFileSync("git", ["-C", root, …], {maxBuffer: 1 << 30})`，且**全文件只有 `diff --numstat` 那一处手工补了
     `-c core.quotepath=false`**，`log --format` 等读面漏掉 ⇒ 非 ASCII 路径（本仓 `goals/`/`tasks/`）被 C-quote
     （`gap-c-quote-sibling-path-emitters-unswept` 的硬规则 5b 同款漂移）。
  3. `packages/quay/src/domain/control-state.ts:167`：**真的仍在自起 git** —— `checkFastActivationSafety` 里的内联
     `const git = (args) => spawnSync("git", …)` 闭包。

**修掉的两处（本分支提交 `e9a7bbac5`）**

- `execution-throughput-profile.ts`：`import { git as runGit } from "./git-runner.ts"`；本地只剩 throw 折叠 + 它
  自己声明的 1 GiB 预算（runner 把 `maxBuffer`/`timeout` 原样透传）。numstat 那处的显式
  `-c core.quotepath=false` **删除** —— runner 现在对**每一条**读都加该 flag，这一次收敛同时修掉上面 (2) 的路径读漂移。
- `control-state.ts`：内联闭包删除，改取 `../kernel/git-runner.ts`（`timeout: 5_000` / `maxBuffer: 1 MiB` 仍是
  该调用方的策略；`status: -1` 与实测非零 exit 在「激活安全检查」里同折为 BLOCKED，因为对激活安全而言「读不到」
  不是放行）。
  **为什么落点是 `kernel/` 而不是 `core/`**：`packages/quay/test/domain-layer.test.mjs` 的 P2 禁止
  `domain/` → `../core/…`（domain 在 core 之下；`core/goal-store*.ts` 已经 import
  `domain/gate-run-options.ts`，那条边闭合目录环）。`kernel/` 是**每层都可 import 的共享原语落点**
  （SPEC §2 P1）。故实现从 `core/git-runner.ts` **下移到 `kernel/git-runner.ts`**，旧路径
  `core/git-runner.ts` 变成 **re-export shim**：四个既有 Core 载体（`core/branch-model` / `goal-merge` /
  `fan-in/ff-merge` / `init/delivery-surface`）import 语句不变、目录边零新增。

**机制（可取下，不是散文）**：`plugin/test/git-runner.test.mjs` 的**按位置**守卫
（`buildNonCodeMask`，注释里提到 `spawnSync("git"` 不算命中）扩到三个新面：
`execution-throughput-profile.ts` 进 plugin 载体表；`domain/control-state.ts` 进新增的 domain 载体表（必须从
`../kernel/git-runner.ts` 取、且自身零 git 调用）；`kernel/git-runner.ts` 叶必须关 quotepath 且保留
`status: -1`，`core/git-runner.ts` 必须 re-export 且**自身零调用**。⛔ 第二份自起 git 再出现在这些载体 ⇒ 判红。
`plugin/test/driver-cli.test.mjs` 的 hermetic 拷贝闭包同步加入新的 kernel 叶（否则拷贝树的 import 链 ERR_MODULE_NOT_FOUND）。

**判据（实跑，读数逐字）**

- `node --test plugin/test/git-runner.test.mjs` → `25/25 pass`（含新的 domain 载体臂与 core shim 臂）
- `node --test packages/quay/test/domain-layer.test.mjs` → `5/5 pass`（P2/P3 在真实树上仍零违规）
- `node --test plugin/test/execution-throughput-profile.test.mjs` → `16/16 pass`
- `node --test plugin/test/driver-runtime-control-plane.test.mjs` → `11/11 pass`
- `node --test plugin/test/driver-cli.test.mjs` → `21/21 pass`
- `node plugin/scripts/archguard-runner.ts --root .` → `PASS — no dependency cycles in any scope`（六个 scope
  全 `evaluated=true`，`src` scope `entitySccCount=0 directoryCycleCount=0`）
- `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-git-spawn-helper-nine-files --allow-thin`
  → `ℹ tests 420 / ℹ pass 420 / ℹ fail 0`，`rc=0`（静态检查层全绿；`git-runner.test.mjs` 的用例在同一份日志
  1717–1830 行实跑，含新增的三条守卫臂）
- 收尾复跑（每次 `git merge develop` 之后）：`worker-driver.ts --verify-run` 两次均
  `{"exitCode":0,"classification":"green","mustFix":[],"failures":[]}`
  （`wallMs` 130172 @ develop `cc53d5e42`；`wallMs` 136178 @ develop `8acaf5155`）
- `anti-drift-touches-check --merge-target develop` → `ANTI-DRIFT OK — 7 actual file(s), all within declared
  Touches (13 glob(s))`
- scoped-gate 缓存：`.quay/scoped-gate-cache.json` 的 developSha=`8acaf515562894af02a201fc9785ea38b6b7c971`
  ＝最后一次 verify-run 实测的那棵树的 develop 侧（`HEAD^2`）。⚠️ 缓存写明的是**被实测的树**，不是写入时刻
  develop 的 tip（此后 develop 又前进了 ⇒ 驱动按它的既有比对重跑，方向安全：⛔ 不会把没测过的树当成绿）。

**finding 的复发面（诚实记录，⛔ 不是本任务的修复对象）**：探针的谓词是「同一 symbol 在 ≥2 文件被声明」，
因此它**在收敛后仍会看到**这些文件里的 `function git` 折叠 —— 五个折叠 + 两份 runner 定义是**有意的**。
本任务把「还有谁在自起 git」从 9 个名字里的 2 个真重复压到 0，并让下一个第 3 份**必然判红**（位置守卫＝
可被取下的门槛，⛔ 不是「已注意到」）。

## Dark axis（ADR-007）

- L_G archguard: cycles=0, entitySccCount=0, directoryCycleCount=0, scopes=6（全 evaluated）
- L_D git-invocation-sites: before=254 after=252（同一谓词：`plugin/scripts` + `packages/quay/src` 的代码位置
  `spawnSync/execFileSync/execSync/spawn("git"`，`buildNonCodeMask` 掩掉注释；develop 侧 = `git archive develop`
  后同一脚本实跑，worktree 侧 = 同一脚本实跑）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `git-spawn-helper-nine-files`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797766620698`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/defect-latency-pair.ts`
- `plugin/scripts/dev-stats-collect.ts`
- `plugin/scripts/direct-to-develop-bypass-check.ts`
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/git-runner.ts`
- `plugin/scripts/phase-declare.ts`
- `packages/quay/src/core/git-runner.ts`
- `packages/quay/src/domain/control-state.ts`
- `packages/quay/src/kernel/git-runner.ts`
- `plugin/test/git-runner.test.mjs`
- `plugin/test/driver-cli.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-git-spawn-helper-nine-files.md`
