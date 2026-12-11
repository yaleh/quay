---
id: gap-scoped-gate-misses-directory-scan-ratchets
title: scoped gate 按 basename/import 选测试，漏掉「目录扫描型 family-wide ratchet」⇒ 新增脚本的任务在
  fan-in 才红
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding
`plugin/scripts/select-tests-for-touches.ts` 把 Touch 映射到测试只走四条路：直接路径、basename 对、mirror fold、import 边。它没有「新增文件落在某测试 readdir 的目录里」这条关系，因此**目录扫描型 ratchet 不会进入任务的 scoped gate**。

实测（2026-12-11T05:50Z，`gap-oom-fixture-unit-naming-and-classifier` 的 worktree）：`--task gap-oom-fixture-unit-naming-and-classifier --root ./` 选中 5 个测试（`driver-anchor-memory-envelope` / `full-suite-runner-cgroup` / `full-suite-runner-oom-policy` / `host-resource-adapter` / `oom-classify`），**不含**会红的 `gate-script-base-adoption.test.mjs`。同一模式在 6 小时窗口内出现 2 次：round 74（`shell-exec-bench.ts` 触发 `no module-level parseArgs` 家族红）与 round 91（`oom-classify.ts` 触发 `unknown-arg mode` 家族红）。每次代价 = 一个 worker 会话 + 一轮全量 suite；且 worker 的 pre-merge scoped gate 报绿，给人「已验」的错觉。

受影响测试不止一个：`gate-script-base-adoption` / `capability-catalog` / `archive-exclusion-wiring` / `entry-guard-adoption` / `list-script-basenames-single-source` / `path-scope-single-source` / `repo-root-unification` / `help-contract-incompatible-behaviors` 都读目录而非 import 具体模块。

## Contract
- 新增机制（两半）：① **声明**（`plugin/scripts/scan-scope-declarations.json`，按被扫描目录列出 inventory ratchet 测试 + 带理由的冻结豁免表）；② **完备性**（`--scan-scope-audit` 从源码派生「直接 readdirSync 仓库目录」的测试族，断言 声明 + 豁免 = 派生总数，0 unclassified）。
- **触发条件 = 新增**：Touch 的路径 **不在 baseline（develop→HEAD）且存在于被判定树**，并落在某声明 scope 前缀内 ⇒ 该 scope 的声明测试进入 scoped 选择。只改既有文件 / 指向已删除路径 ⇒ 不触发（这是 AC4 成立的原因）。
- 声明数据缺失是合法的（最小 fixture）；声明数据**存在但不可解析 ⇒ 失败关闭 exit 2**（硬规则 3b：不能读成「没有声明」）。
- baseline 不可得是**独立态**（`scan-scope: not applied — no git baseline …`），且**只在该任务确有落在声明 scope 内的 Touch 时**才打印，不与「无需新增」同形。

## Plan
1. `select-tests-for-touches.ts` 增加 rule 6（`loadScanScopeDeclarations` / `resolveDirExpr` / `detectRepoDirectoryScans` / `auditScanScopes` / `resolveScanScopeBaseline` / `makeBaselineNewness` / `applyScanScope`）+ `--scan-scope-audit` + `--scan-scope-declarations <path>` 反例缝。位置判定复用 `buildNonCodeMask`（注释/字符串/正则里的 `readdirSync(` 不算调用点，硬规则 2），参数解析复用 `codeOnlyText`（保留字符串）。
2. 生成声明数据：8 个 scope、40 个声明测试、4 条带理由的豁免（fixture 复制 / 冻结 fixture 数据）。
3. 测试（`select-tests-for-touches.test.mjs`）：正臂/负臂（git fixture）、声明删除缝、baseline 不可得的独立态、detector 位置判定双向、真实仓库 audit 计数、真实仓库 AC4 抽样不回归、corrupt 声明 fail-closed。

## Acceptance Criteria
- [x] AC1（正臂，真实任务）：一个真实任务的 Touches 新增 `plugin/scripts/<new>.ts` 时，`select-tests-for-touches.ts --task <id>` 的输出包含该目录声明的 scan-scope ratchet 测试（逐条列出 + 打印总文件数）；判据取真实任务读数，不只 fixture。
  — 证据（真实任务 `gap-oom-fixture-unit-naming-and-classifier`，其 worktree 里 `plugin/scripts/oom-classify.ts` 存在且 develop 无此文件）：`select-tests-for-touches.ts --task gap-oom-fixture-unit-naming-and-classifier --root /home/yale/work/quay-worktrees/gap-oom-fixture-unit-naming-and-classifier --scan-scope-declarations plugin/scripts/scan-scope-declarations.json` ⇒ `task …: 21 test file(s)`（原 5 + 16），逐条打印 `scan-scope test: …`，并打印 `scan-scope: 16 test file(s) added from 1 fired scope(s); baseline develop @ bd5a0eda9c26`；`gate-script-base-adoption.test.mjs` 出现 2 次（列表 + marker）。对照（同 root 同 task，仅换回改动前 selector）：5 个测试、0 次命中。
- [x] AC2（负臂，能取假）：Touch 落在声明 scope 之外（如 `packages/quay/src/x.ts`）时该测试不被选中；把某测试的声明删掉后，同一任务的选择结果里它消失。两个方向都要实测。
  — 方向①实测：真实任务 `gap-goal918-carrier-retreat-prod-shaped-gate`（Touches 只有 `packages/quay/src/*` 与 goals/tasks）⇒ 7 个测试、**无** `scan-scope:` marker、无任一 scan-scope ratchet。方向②实测：同一 oom 任务 + 一份删除 `plugin/scripts/` 声明的副本（`--scan-scope-declarations <副本>`）⇒ 21→5 个文件，`gate-script-base-adoption` 命中 2→0；本任务自身的 gate 选择同样 17→2 个文件（丢失的 15 条即声明项，`select-tests-for-touches.test.mjs` 因 basename 对仍在）。fixture 版两个方向另有单测（`AC2 — a touch OUTSIDE …` / `AC2 — removing the declaration …`）。
- [x] AC3（族内完备，硬规则 5b）：仓库内所有对源码目录做 `readdirSync` 的 ratchet 测试，要么声明 scan scope，要么进入一份带计数与理由的冻结豁免表；不允许「既没声明也没登记」的第三种状态。判据 = 计数（声明数 + 豁免数 = 扫描型测试总数），并打印前 3 条。
  — 读数（`select-tests-for-touches.ts --scan-scope-audit --root .`，exit 0）：`detected scan-type tests: 44` / `declared: 40` / `exempt: 4` / `unclassified: 0` / `declared-but-not-detected (informational): 1`（`list-script-basenames-single-source`，其扫描委托给 fs-walk.ts 故 detector 看不到，仍显式声明）；40+4=44 成立；前 3 条已打印（declared/exempt 各 3）。族派生器按位置判定：mention-only（注释/字符串）与 tmp-dir 两个负控制见单测。
- [x] AC4（不回归）：不新增文件的既有任务，其 `--for-task` 选择结果与改动前逐字相同；用改动前保存的选择清单做逐项 diff（新增 0 条）。
  — 全量读数（改动前 selector = 主检出 `/data/home/yale/work/quay/plugin/scripts/select-tests-for-touches.ts`，改动后 = 本 worktree；同一 root、同一 task store、baseline develop @ 4b1a5cd3）：`tasks compared: 3374` / `identical selection: 3373` / `differs: 1`（= 本任务自身，它**新增** `plugin/scripts/scan-scope-declarations.json`，按其定义应当触发）/ `unexplained (removals / non-declared additions): 0`。首轮读数曾是 274 条新增（stale Touches 指向已删除路径被误判为「新增」），加「存在于被判定树」这一合取项后归 0——这一条本身就是判据能取假的证明。

## Definition of Done
- [x] 声明机制被**真实选择器**读取（不是只在单测里被读）：一次真实 `scripts/test.sh --for-task <new-script-task>` 的 pre-merge scoped gate 打印并运行了会红的那条 ratchet。
  — 本 worktree 的 pre-merge scoped gate（`bash scripts/test.sh --for-task gap-scoped-gate-misses-directory-scan-ratchets --allow-thin`）：选中 17 个文件（1 条 basename 对 + 16 条声明 ratchet，因本任务 Touches 新增 `plugin/scripts/scan-scope-declarations.json` 而触发 rule 6），`ℹ tests 251 / pass 251 / fail 0`；日志中实际出现 `no module-level parseArgs in plugin/scripts bypasses`（gate-script-base-adoption）、`capability-catalog excludes archive`（capability-catalog）、`AC1 — repoRoot is defined exactly once`（repo-root-unification）、`every -check.ts exits 0 + prints usage`（help-contract-incompatible-behaviors）各 1 次。真实任务读数（新增 `.ts` 的那个任务）见 AC1。
- [x] 反例判据（一条命令可查）：把声明 seam 关掉后同一次运行丢掉该测试 ⇒ 证明 AC 测的是机制而不是 fixture。
  — 一条命令即可复现：`select-tests-for-touches.ts --task gap-oom-fixture-unit-naming-and-classifier --root <oom worktree> --scan-scope-declarations <删掉 plugin/scripts 声明的副本> --allow-thin | grep -c gate-script-base-adoption` ⇒ `0`（带原声明 ⇒ `2`）；同形地，本任务 `--paths-only` 选择在删声明后 17→2。

## Touches
- plugin/scripts/select-tests-for-touches.ts
- plugin/scripts/scan-scope-declarations.json
- plugin/test/select-tests-for-touches.test.mjs
- plugin/test/gate-script-base-adoption.test.mjs
- tasks/gap-scoped-gate-misses-directory-scan-ratchets.md

## Validation
- `node --test plugin/test/select-tests-for-touches.test.mjs` — 35/35 pass（含 10 条新 scan-scope 测试）。
- `bash scripts/test.sh --for-task gap-scoped-gate-misses-directory-scan-ratchets --allow-thin`（pre-merge scoped gate，merge develop 之后）— 251/251 pass，exit 0。
- `node --test` 另跑的 plugin/scripts inventory ratchet 集（capability-catalog / archive-exclusion-wiring / gate-script-base-adoption / repo-root-unification / checker-mutation-check）— 75/75 pass，确认新增的 `scan-scope-declarations.json`（.json 不计入 catalog 扩展名集）不触发任何 inventory ratchet。
- `--scan-scope-audit` — exit 0，44 = 40 + 4，0 unclassified。
- 全量 task store AC4 diff — 3374 任务，3373 逐项相同，唯一差异是本任务自己（新增文件），0 条无法解释的新增/删除。
- anti-drift Touches check — `ANTI-DRIFT OK: 3 actual file(s), all within declared Touches (5 glob(s))`。
- 反例缝 — 同任务同 root，声明删除后 15 条 ratchet 从选择集消失（2→0 命中 / 17→2 文件）。

## Dark axis (ADR-007)
该轴仍暗,理由: 本任务只改测试选择器与其声明数据（plugin/scripts + plugin/test），archguard 的 L_D/L_G 扫描面是 packages/ 而本任务未触及 → 该读数在本任务内结构上无法取假，故不把它充当测量；新增的两条 import 边（source-text-lib.ts / checker-lib.ts）经 grep 确认无反向边，不引入环。