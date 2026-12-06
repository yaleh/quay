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

### ⛔ 没修的部分（写明，不略过）

- `plugin/scripts` 里仍有 **28 处内联拼写**（20 个文件，含 5k 行的 `full-suite-runner.ts`）直接写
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
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/quay-state-paths.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-quay-state-path-literals.md`

## ADR-007 dark-axis record
- L_D import-graph-check（本 worktree 实跑）: files=646 edges=1866 valueEdges=1702 typeEdges=164 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 evaluated=true verdict.ok=true —— 新增的是**叶子**模块（只 import `node:path`），五个 former 载体改为 import 它，未引入任何环或反向边。
- L_G archguard: 该轴仍暗,理由:本 worktree 内没有可跑的 archguard CLI 读数（god-package / 重复抽象无读数），且本次改动是把两个载体名的派生收敛到单一正本、删除四个私有副本，抽象数**减少**而非增加。
