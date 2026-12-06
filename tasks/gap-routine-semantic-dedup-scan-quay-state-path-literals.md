---
id: gap-routine-semantic-dedup-scan-quay-state-path-literals
title: "semantic-dedup-scan: The same .quay state paths are re-derived per
  module with no shared constant module: 201 distinct `.quay/<path>` literals
  across 295 files, top repeats .quay/c"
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
The same .quay state paths are re-derived per module with no shared constant module: 201 distinct `.quay/<path>` literals across 295 files, top repeats .quay/config.yml 463, .quay/routine-findings.jsonl 198, .quay/verification-round.jsonl 52, .quay/full-suite-state.json 42 (byte-identical helpers at red-window-triage.ts:157/suite-state-trigger.ts:514 and perfile-failure-rate.ts:179/suite-state-trigger.ts:523).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796348300198` · ts `2026-12-04T01:38:20.198Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`defaultStateFile`、`statePath`、`carrierPath`、`roundsPath`
- 涉及文件：
- `plugin/scripts/red-window-triage.ts:157`
- `plugin/scripts/suite-state-trigger.ts:514`
- `plugin/scripts/perfile-failure-rate.ts:179`
- `plugin/scripts/suite-state-trigger.ts:523`
- kind：`identity-replication`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-04T01:38:20.198Z

## Disposition

**结论：修掉（extract）。⛔ 不是「已注意到」结案。**

### 修了什么

新建唯一正本 `plugin/scripts/quay-state-paths.ts`（**叶子模块**：只 `import path from "node:path"`，
无其它 import、无副作用，故三个独立 CLI 入口都能 import 它而不互相耦合 `main()`）。
finding 点名的四个私有 helper 全部改调它：

| former private helper | carrier | 处置 |
|---|---|---|
| `red-window-triage.ts:156 defaultStateFile(root)` | `full-suite-state.json` | 删除；调用点改 `fullSuiteStatePath(root)` |
| `suite-state-trigger.ts:513 statePath(root)` | `full-suite-state.json` | 删除；4 个调用点改 `fullSuiteStatePath(root)` |
| `perfile-failure-rate.ts:179 carrierPath(root)` | `verification-round.jsonl` | 保留导出名；改 `export const carrierPath = verificationRoundPath` |
| `suite-state-trigger.ts:522 roundsPath(root)` | `verification-round.jsonl` | 删除；3 个调用点改 `verificationRoundPath(root)` |

**硬规则 5b 扫描**（同一原则在其它文件/行的适用点）另发现**两处**同一路径的第二份常量，一并收敛到
同一正本（**保留原导出名，调用面逐字不变**）：
`suite-execution-form-counter.ts:62 DEFAULT_VERIFICATION_ROUND_REL`、`resource-anomaly-detector.ts:77 UNIFIED_RECORD_REL`。

### 判据（一条命令可查；取假即红）

`plugin/test/quay-state-paths.test.mjs` 的 ② position —— `plugin/scripts` 下（正本自身除外）
**0** 处私有 re-derivation。实跑读数：

    node --test plugin/test/quay-state-paths.test.mjs
      ⇒ tests 4 / pass 4 / fail 0
    grep -rn 'return path\.\(posix\.\)\?join(<ident>, "\.quay", "\(full-suite-state\.json\|verification-round\.jsonl\)")' \
        --include=*.ts plugin/scripts/ | grep -v quay-state-paths.ts | wc -l
      ⇒ 0

该 predicate 是**结构性、名字无关**的（backreference 绑 `<root>` 标识符，⛔ 不绑 helper 名 ——
改名 `stateFile` / `roundFile` 藏不住），且**双向受检**（硬规则 2 / 3b）：
四个**逐字 former body** 必须读成「私有副本」（否则判据不能取假、等于没测），而
adopted / 改名参数 / 另一载体 / 注释提及 四种拼写必须读不成。

### 2026-12-07 续做：上一轮 scoped-gate 红的成因与处置

上一轮在 scoped-gate 退出。根因：merge develop 后，develop 新建的
`plugin/scripts/suite-evidence-report.ts` 新增 **2** 处内联拼写
（`path.join(stateDir, "full-suite-state.json")`、`path.join(stateDir, "verification-round.jsonl")`），
使 ④ ratchet 读到 **30 > baseline 28** 而红 —— ⛔ 不是本任务实现有误，是 develop 侧新写入。

**处置：迁移这 2 处到正本，⛔ 不抬高 baseline**（ratchet 语义是「只降不升」）：该文件改为
`stateDir = path.join(root, QUAY_DIR)` / `stateFile = fullSuiteStatePath(root)` /
`roundRecordFile = verificationRoundPath(root)`，并 import 自 `quay-state-paths.ts`。
实跑读数（本 worktree）：`node --test plugin/test/quay-state-paths.test.mjs` ⇒ **tests 4 / pass 4 / fail 0**，
④ 计数 **28 = baseline 28**（逐条扫描读数：28 处，与 baseline 相等）；同轮
`node --test plugin/test/suite-evidence-report.test.mjs` ⇒ **16 / 16 pass**（被改文件自身无回归）。

### ⛔ 没修的部分（写明，不略过）

- `plugin/scripts` 里仍有 **28 处内联拼写**（18 个文件，含 5k 行的 `full-suite-runner.ts`）直接写
  `path.join(root, ".quay", "<carrier>")`。它们是**各自边界上的使用**，不是**被重新实现的 helper**
  —— finding 的 `dupKind: identity-replication` 指的是后者。迁移动 20+ 个生产 driver，风险 ≫ 收益，
  故本任务不动；正本已就位，故 ④ 给一条**只降不升**的 ratchet（baseline 28，新增即红并打印位置）。
- `packages/quay/src/**` 的 4 处内联拼写属**另一个交付面**（Core 与 plugin 不能跨边界 import，
  同 `plugin/scripts/fs-path.ts` 的约束），不在本判据的扫描面内。
- **finding 的 201 / 463 计数不是本缺陷的量**：`.quay/config.yml` 出现 463 次是**对路径的引用**
  （文档、allowlist、capability-catalog 声明），不是**常量的第二份实现**；把它们当重复删会伤及语义。
  判据只数 re-derivation。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `quay-state-path-literals`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796348300198`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/quay-state-paths.ts`
- `plugin/scripts/red-window-triage.ts`
- `plugin/scripts/suite-state-trigger.ts`
- `plugin/scripts/perfile-failure-rate.ts`
- `plugin/scripts/suite-execution-form-counter.ts`
- `plugin/scripts/resource-anomaly-detector.ts`
- `plugin/scripts/suite-evidence-report.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/quay-state-paths.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-quay-state-path-literals.md`

## ADR-007 dark-axis record
- L_D import-graph-check（本 worktree 实跑，2026-12-07）: files=648 edges=1875 valueEdges=1711 typeEdges=164 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 evaluated=true verdict.ok=true —— 新增的是**叶子**模块（只 import `node:path`），六个 former 载体改为 import 它，未引入任何环或反向边。
- L_G archguard: 该轴仍暗,理由:本 worktree 内没有可跑的 archguard CLI 读数（god-package / 重复抽象无读数），且本次改动是把两个载体名的派生收敛到单一正本、删除四个私有副本，抽象数**减少**而非增加。

## Blocker

**2026-12-06T19:42:10.729Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: scoped check: run_checker "checked-in-write-check" node --no-warnings --experimental-strip-types "/data/home/yale/work/quay-worktrees/gap-routine-semantic-dedup-scan-quay-state-path-literals/plugin/scripts/checked-in-write-check.ts" --changed --root "/data/home/yale/work/quay-worktrees/gap-routine-semantic-dedup-scan-quay-state-path-literals"
PASS: 1 delta task file(s) + neighbours (1 task(s) total) — no split-or-commit violation attributable to this delta (base develop); the whole-store pass remains at the full-tier gate.
test-impl-census: checked 1089 test files · clean 1089 · impl-deleted 0
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
PASS: no checked-in-tree writes: 4 write-verb call(s) across 1 executed input(s), 0 inside the tree — delta against develop (1 of 9 delta path(s) judged; unchanged test files are NOT judged by --changed)
test-isolation-check — 1089 glob file(s), 19 current violation(s) [fixed-path-write=10 shared-build-artifact-write=0 spawns-test-sh=4 process-exit-1=5 mkdtemp-no-cleanup=0 live-data-dir-write=0 shared-root-mkdtemp=0]
  packages/quay-native/test/gate-checked-state.test.mjs:fixed-path-write  (line 26) const tasksDir = path.join(__dirname, ".tmp-gate-checked-state-test");
PASS: all 19 violation(s) are baselined in plugin/test-isolation-violations.txt; the list can only get SHORTER (no additions, no growth, no stale entries).
- run_id：wk-prod-anchor
- session_id：b1f454ac-f96c-44f5-80c0-eb7af8d630f2
- 已由 2026-12-07 续做修复：见「### 2026-12-07 续做」——scoped-gate 红的根因（develop 新增 2 处内联拼写使 ④ ratchet 30>28）已迁移收敛，计数回到 28。
