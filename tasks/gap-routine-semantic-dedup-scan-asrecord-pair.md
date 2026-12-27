---
id: gap-routine-semantic-dedup-scan-asrecord-pair
title: "semantic-dedup-scan: Byte-identical `v !== null && typeof v === 'object'
  && !Array.isArray(v)` guard in two module-level declarations in the same
  directory, each inside an identica"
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
Byte-identical `v !== null && typeof v === 'object' && !Array.isArray(v)` guard in two module-level declarations in the same directory, each inside an identical copy-pasted asArray/asNum/asStr coercer block; no asRecord exists in any shared home.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798371646316` · ts `2026-12-27T11:40:46.316Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|asrecord-pair`
- 观测符号：`asRecord`
- 涉及文件：
- `plugin/scripts/ci-red-attribute.ts:197`
- `plugin/scripts/suite-evidence-report.ts:296`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|asrecord-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T11:40:46.316Z

## Disposition（处置结论）
**修掉**（不是「已有机制在管」）。实现 commit `e2a2bd539`，单一落点
`packages/quay/src/kernel/plain-record.ts`（kernel leaf，零 import），导出 `isPlainRecord` / `recordOrNull`；
`recordOrNull` 经 `isPlainRecord` 实现 ⇒ guard body 在 leaf 内也只有一份。

重测（硬规则 2：不引用 finding 报的数，重跑它自己的谓词）：修前同一问题在 `develop` 上有 **7 个私有声明**
（`asRecord`×2 + `isRecord`×2 + `isPlainObject` + `isPlainMapping` + `isObj`，分布在 `plugin/scripts/` 与
`packages/quay/src/init/` 两侧）+ **16 处同 body 内联**（`ci-runs-collect`×5、`design-evolution-readings`×2、
`gate-script-base`、`open-semantic-discovery-routine`、`prod-data-audit`、`relaxed-dispatch-ledger`、
`workflow-runner-self-hosted-check`×2、`core/config.ts`、`core/goal-round-carrier.ts`）⇒ 现全部收敛。
硬规则 5b：被报的 2 个之外，另外 5 个声明与 16 处内联是在同一载体里 grep 出来的，不是只修被报的。

**两处有意不并入**（理由写在 pin 测试里，不是遗漏）：
- `packages/quay/src/primitives/session-schema.mjs#isPlainObject` —— 纯 JS 共享原语，其字节被
  `plugin/scripts/primitives-drift-manifest.json` 的 sha256 钉住并跨仓共享；**已有机制在管**：改动即
  `primitives-drift-check` RED。pin 测试⑥**断言这个钉仍存在**（钉没了测试就红，豁免不会悄悄变成偏好）。
- guard 的 **truthiness 拼写**家族（`x && typeof x === "object" && !Array.isArray(x)`，约 50 处）—— 是**另一种
  拼写**、另一个 concept（本 finding 的 kind 是 `byte-identical-body`）；未在本任务迁移，属另一条 finding 的
  范围。前 3 例：`archguard-runner.ts:271`、`carrier-retention.ts:154`、`carrier-retention.ts:179`。

**seam pin 的连带更新**（`packages/quay/test/profiles-carrier.test.mjs`）：`isPlainMapping` 是该 seam 的
私有符号，其 body 现在归 kernel leaf ⇒ pin 从「必须在 seam 内**声明**」改为「必须以**原名** import 到 leaf」，
仍是位置判定、仍按名报 `seam-missing:<sym>`；并新增 `kernel-leaf-missing` 作为**仪器失败**态（leaf 消失不得
读成「干净」）。⛔ 不是把符号从清单里删掉——十条符号仍逐条枚举。

**复发是否可检**（Effect Prediction 的判定器不是承诺而是产物）：
`packages/quay/test/kernel-record-narrow.test.mjs`
- ①a 精确 body 文本在全生产树只出现在一个文件（leaf）；
- ①b **任何**文件都不得**声明** plain-object guard 谓词（**两种拼写都算**，参数名无关、`function` 与
  `=>` 两种形式都算）—— 只查文本会被「改一个合取项的名字」绕过；
- ②7 个原声明点必须**经 import 到达** leaf（① 单独也能被「删掉调用点」满足）；
- ③/④ 行为 + 负控制（含「域投影 `? fm.goal_ac : undefined`」与「`{}` 默认契约」两种近邻**不**匹配）。
活体负控制：把一份复本注入 `plugin/scripts/zz-probe-copy.ts` ⇒ ①a 与 ①b 同时变红，探针随后删除。

## Resolution（ADR-007 暗轴记录）
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0（2026-12-28 续跑轮在本 worktree
  实跑 `plugin/scripts/import-graph-check.ts`：files=812 / edges=2671，exit 0）—— 新 leaf 没有引入环、没有引入
  `packages→plugin` 反向边、kernel 边界保持。
- L_G 该轴仍暗,理由:archguard god-package/duplicated-abstraction 读数本轮未在 worktree 上取（worker 会话无该
  调用路径），而本改动不新增包、不新增抽象层——只是把一个已存在的 guard 收敛到 kernel leaf。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `asrecord-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798371646316`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence（2026-12-28 续跑轮：修 fan-in 静态闸）

上一轮 fan-in 在 `checker-mutation-check(exit=1)` 处 fail-closed（suite 根本没开跑）。本轮读 true-cause log
（`.quay/fan-in-suite-gap-routine-semantic-dedup-scan-asrecord-pair~wk-prod-anchor~1798397978262-c76daa.log`）
定位到 **full-tier**（不是 change-tier，change-tier 一直是绿的）三例：

1. `capability-catalog`：always-red —— 本任务的改动让 `gate-script-base.ts` 第一次 import 了
   `../../packages/quay/src/kernel/plain-record.ts`，而该 case 的 fixture 把入口的 local import 图
   **扁平复制**进 `plugin/scripts/`，跨包路径在 fixture 里解析失败 ⇒ 入口在 module resolution 处就死了，
   被报成「checker always-red」，看起来像 checker 坏了。
2. `rhythm-consumer-check`：stayed-green，同一根因（同一个扁平复制器；入口 `--json` 产 0 行 ⇒ 判据 1 空转）。
3. `outer-tick-log-check`：always-red，**与本 delta 无关的既存缺陷** —— fixture 用 `date -u +%H:%M` 写标签，
   而 checker 拿 `date -r "$LOG" +%H:%M`（**本地时区**）比大小；UTC+8 下 UTC 小时 > 本地小时的那 8 小时里
   恒报 `future-label`。在 develop 的 pristine 导出上同样复现 ⇒ 不是本分支引入（但当下正把闸关着）。

同一根因的**第四处**是 scoped 门里的测试 fixture，不是 mutation case：
`plugin/test/capability-catalog.test.mjs` 的 `sharedBaseline()` 只复制 `plugin/scripts/`，于是
`gate-script-base.ts` 的跨包 import 在 `cap-cat-*` 临时树里同样解析失败，**6 个测试**红（`archive/** exclusion`、
AC1c、AC5 no-command-substitution、AC3、① entry gate ×2），报的却是「catalog 退出非零」。

修法（修的是仪器/fixture，不是把闸调松）：
- 两个 mutation case 的 `copy_local_imports` 改为 **path-preserving**：按 repo-relative 位置复制、支持 `../`
  跨包依赖、递归且防环；仍**不**手写依赖清单（清单会腐化成下一个「fixture 缺文件」）。
- `capability-catalog.test.mjs` 的 fixture 增加 `copyCrossTreeDeps`：把被复制脚本**自己**的 relative import
  里解析到 `plugin/scripts/` 之外的部分按同一 repo-relative 位置补进 fixture（`sharedBaseline` 落盘、
  `materializeScripts` 用 hard link 带进每个测试树），同样是递归/防环/无手写清单。
- `outer-tick-log-check` fixture 标签改用本地时间，与 checker 及真实 tick-log 行同一时区。

读数（本 worktree 实跑）：
- `bash plugin/scripts/checker-mutation-check.sh --check`（full tier）：`checkers_total: 90 /
  checkers_with_mutation: 90 / mutations_that_stayed_green: 0 / mutations_that_always_red: 0 / uncovered: 0`
  ⇒ `RESULT: PASS`
- `--check-changed`（delta 只含 1 个 checker carrier `workflow-runner-self-hosted-check`）：PASS
- `node --test plugin/test/capability-catalog.test.mjs`：tests 18 / pass 18 / fail 0
- `node --test packages/quay/test/kernel-record-narrow.test.mjs packages/quay/test/profiles-carrier.test.mjs`：
  tests 15 / pass 15 / fail 0
- 活体负控制（本轮重跑）：注入 `plugin/scripts/zz-probe-copy.ts` 复本 ⇒ ①a 与 ①b 同时 RED；删除后恢复 GREEN
- `plugin/scripts/import-graph-check.ts`：files=812 edges=2671，valueSccs=0 typeSccs=0 reverseEdges=0
  kernelViolations=0，exit 0
- `git merge develop`：唯一冲突 `plugin/scripts/open-semantic-discovery-routine.ts`（两侧各加一条 import）⇒
  语义并集，两条 import 都保留，无 unmerged path

## Evidence（2026-12-28 续跑轮 2：fan-in 全量 suite 的 145 红）

上一轮 exited-not-landed：full suite `# fail 145`，全部落在 22 个文件，全部报「AC-NNN NOT-EVALUATED / 判据从未真跑」
或「mutation stayed-green」。读 true-cause suite log 后定位为**同一个 fixture 缺陷**，不是本任务的实现问题：

- 根因：`gate-script-base.ts` 新增的「到达 kernel leaf」一跳。载体里当时有 **7 份**同题 walker
  （5 个 JS 夹具按 **basename 扁平**写入 `path.join(root, "plugin", "scripts", path.basename(src))`；
  `capability-catalog.test.mjs` 上一轮已 path-preserving，但只跟 `import`；2 个 bash mutation case
  同样只跟 `import`）。一旦闭包走到
  `../../packages/quay/src/kernel/plain-record.ts`，扁平树里那个 specifier 解析到**不存在的路径**，
  只跟 import 的 walker 则在 re-export shim 处少走一跳；被复制脚本在 module resolution 处直接死掉：
  - 17 个 `ac*-criterion-address-derivation` + `live-web-address` + `goal-preview`：helper `exit=1` ⇒
    `carrier-helper-unavailable` ⇒ 判据 exit 3（「没真跑」被读成「产物不合格」）；
  - `freshness-distance-counting` 的 mutation arm、`worker-driver-resident-s07` 的两个 mutation arm：
    同样的 module resolution 死法 ⇒ 读成「mutation 没变红 / checker 缺陷」；
  - `archive-exclusion-wiring` 的 catalog 负控制、`capability-catalog` 的 mutation case：同上，
    读成「checker always-red」；
  - `develop-deliver-tgz-evidence-transport`：这是**真的产品层缺陷**——交付面把 verify closure 以
    FLAT 方式 `scp … :~/` 发到远端 $HOME，`../../packages/…` 在远端必然 `IMPORT-ESCAPES-REMOTE`。

修法（修仪器/交付面，不是把闸调松）：
1. `plugin/test/helpers/script-closure-copy.mjs`：**唯一**一份「path-preserving、import+export 都跟」的
   闭包复制器。5 个扁平夹具改为调用它；`capability-catalog.test.mjs` 的 `copyCrossTreeDeps` 删除、改用同一份；
   两个 bash mutation case 的 `copy_local_imports` 补上 `export … from`（bash 侧不共享 JS 实现，注释写明理由）。
   ⛔ 复制的是字节、不改 specifier：被测的必须是 shipped 文本（硬规则 4 推论三）。
2. `plugin/scripts/plain-record.ts`：plugin 侧 re-export shim（同 `write-json-atomic.ts` 惯例）；
   `gate-script-base.ts` 改 import `./plain-record.ts`。交付面 `transport_flat_files` 运 **kernel leaf 本身**
   （落远端 `$HOME/plain-record.ts`，`./plain-record.ts` 恰好解析到它），shim 不上远程。
3. `capability-catalog-declarations.json` 为 shim 补 QUESTION/CADENCE/INVALIDATION/LAST_REAFFIRMED/
   MATCHING/CONSUMER 六项（catalog 506 scripts / 506 declared / 0 unclassified）。
4. sh-census 是 **SHRINK-ONLY** 棘轮（baseline 抬过 HEAD 本身即红）⇒ 两个 kernel leaf 共享同一物理行，
   读数保持 6908 ≤ 6908，⛔ 不抬基线。

读数（本 worktree 实跑，均非「计划」）：
- 17 个 `ac*-criterion-address-derivation` + `goal-preview` + `live-web-address`：**263/263 pass**
- `freshness-distance-counting` + `archive-exclusion-wiring` + `worker-driver-resident-s07`：**35/35 pass**
- `develop-deliver-tgz-evidence-transport` + `capability-catalog` + `kernel-record-narrow` +
  `profiles-carrier`：**55/55 pass**（transport selfcheck：shipped set = 11 flat，positive violations=0；
  `import-face gate-script-base.ts -> [./git-runner.ts ./plain-record.ts node:child_process node:fs node:path node:url]`）
- `checker-mutation-check.sh --check-changed`：**PASS**（4 checkers，mutations_that_stayed_green=0，
  mutations_that_always_red=0）
- `sh-census-check.ts --root .`：**PASS**（6908 ≤ 6908，duplicateCopies=0）
- `import-graph-check.ts`：files=812 edges=2671，valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0，exit 0
- `registry-bare-filename-scan.ts --check --root .`：exit 0（1093 extra-kind refs，none in dead set）
- `capability-catalog.sh --summary`：506 scripts | 506 declared | 0 unclassified
- scoped 门（`scripts/test.sh --for-task … --allow-thin`）：**exit 0**，tests 821 / pass 820 / fail 0 / skipped 1，
  static checks（含 checker-mutation-check-changed、sh-census-check）全部 PASS
- 活体负控制（上一轮已做、本轮未重跑）：注入 `plugin/scripts/zz-probe-copy.ts` 复本 ⇒ ①a/①b 同红，删除后恢复绿

⛔ 这些都是**生产载体上取到的读数**（helper 在真实 temp 树上真跑、交付面 selfcheck 读真实 flat 集），
不是 fixture 回声。

## Touches
- `plugin/scripts/ci-red-attribute.ts`
- `plugin/scripts/suite-evidence-report.ts`
- `plugin/scripts/ci-runs-collect.ts`
- `plugin/scripts/cross-project-dogfood-routine.ts`
- `plugin/scripts/design-evolution-readings.ts`
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/mcp-blacklist-resolve.ts`
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `plugin/scripts/prod-data-audit.ts`
- `plugin/scripts/relaxed-dispatch-ledger.ts`
- `plugin/scripts/routine-driver-consistency.ts`
- `plugin/scripts/throughput-ab.ts`
- `plugin/scripts/workflow-runner-self-hosted-check.ts`
- `plugin/scripts/checker-mutation-cases/capability-catalog.sh`
- `plugin/scripts/checker-mutation-cases/rhythm-consumer-check.sh`
- `plugin/scripts/checker-mutation-cases/outer-tick-log-check.sh`
- `plugin/test/capability-catalog.test.mjs`
- `packages/quay/src/core/config.ts`
- `packages/quay/src/core/goal-round-carrier.ts`
- `packages/quay/src/init/profiles-carrier.ts`
- `packages/quay/src/kernel/plain-record.ts`
- `packages/quay/test/kernel-record-narrow.test.mjs`
- `packages/quay/test/profiles-carrier.test.mjs`
- `plugin/scripts/plain-record.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/develop-deliver-tgz.sh`
- `plugin/test/helpers/script-closure-copy.mjs`
- `plugin/test/live-web-address.test.mjs`
- `plugin/test/develop-deliver-tgz-evidence-transport.test.mjs`
- `plugin/test/freshness-distance-counting.test.mjs`
- `plugin/test/archive-exclusion-wiring.test.mjs`
- `plugin/test/worker-driver-resident-s07.test.mjs`
- `packages/quay/test/helpers/live-web-address-fixture.mjs`
- `tasks/gap-routine-semantic-dedup-scan-asrecord-pair.md`

## Blocker

**2026-12-27T19:26:42.266Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite never started (0/1204 files) — static-check red — failed checkers: checker-mutation-check(exit=1) (0 tests executed) — static gate failed closed on checker-mutation-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-routine-semantic-dedup-scan-asrecord-pair~wk-prod-anchor~1798397978262-c76daa.log
- run_id：wk-prod-anchor
- **2026-12-28 已解除**：两处 mutation-case fixture 缺陷 + 一处 UTC/本地时区缺陷 + 一处测试 fixture 缺陷已修，full-tier / change-tier mutation check 与 scoped 门均 PASS（读数见 `## Evidence`）。
- **2026-12-28 续跑轮 2 也解除**：全量 suite 的 145 红（22 文件）已定位为 7 份扁平/import-only 闭包 walker + 一处交付面 flat 缺陷，全部修复；scoped 门 exit 0（821 tests / 0 fail）。
