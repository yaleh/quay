---
id: gap-routine-semantic-dedup-scan-read-file-null-fallback-five
title: "semantic-dedup-scan: Five byte-identical
  `try{readFileSync(p,'utf8')}catch{null}` bodies; three of those files already
  import gate-script-base.ts whose readFileSafe:394 returns '' "
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
depends_on:
  - gap-build-dist-missing-gomemlimit-unbounded-esbuild-service
---
## Finding
Five byte-identical `try{readFileSync(p,'utf8')}catch{null}` bodies; three of those files already import gate-script-base.ts whose readFileSafe:394 returns '' instead of null, so the null contract has no shared home — and three other same-named readText defs (task-granularity-advice.ts:110, enum-surface-parity-check.ts:475, tick-core-static-check.ts:415) are genuinely different failure contracts.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796348300198` · ts `2026-12-04T01:38:20.198Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`readText`、`readProc`、`defaultReader`
- 涉及文件：
- `plugin/scripts/checker-mutation-check.ts:194`
- `plugin/scripts/server-restart-inflight-verify.ts:151`
- `plugin/scripts/verify-plugin-channel-assertions.ts:118`
- `plugin/scripts/send-to-session.ts:152`
- `packages/quay/src/kernel/proc-identity.ts:51`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-04T01:38:20.198Z

## Disposition（本任务实跑）

**复核**：finding 记录在 `.quay/routine-findings.jsonl` line 4127（runId / findingId / verdict / suggestedAction 逐字对上）。
五处拷贝逐处确认：`checker-mutation-check.ts` 的 `readText`、`server-restart-inflight-verify.ts` 的 `readProc`、
`verify-plugin-channel-assertions.ts` 的 `readText`、`send-to-session.ts` 的 `targetInboundPolicy` 内联 `readFile` 默认值、
`packages/quay/src/kernel/proc-identity.ts` 的 `defaultReader`。四者（除 kernel 那一个）确实已经 import `gate-script-base.ts`。

**为什么不能直接用 `readFileSafe`**：`readFileSafe` 的失败值是 `""`，与「文件为空」同形。四个调用点都靠
`null` 区分「读不到」与「读到空」，折成 `""` 正是硬规则 3b 禁止的「读不懂 ⇒ 伪装成合格」。所以缺的是一条**null 分支**，不是一条新依赖。

**修掉的（五个机制层 + 一个 finding 未点名的第六条，硬规则 5b）**：
- `plugin/scripts/gate-script-base.ts` — 新增 `readFileOrNull(p): string | null`，紧邻 `readFileSafe`，注释写明两者语义分工与硬规则 3b 依据
- `plugin/scripts/checker-mutation-check.ts` — `readText` 删除，4 处调用改走 `readFileOrNull`
- `plugin/scripts/server-restart-inflight-verify.ts` — `readProc` 删除，4 处调用改走 `readFileOrNull`
- `plugin/scripts/verify-plugin-channel-assertions.ts` — `readText` 删除，10 处调用改走 `readFileOrNull`
- `plugin/scripts/send-to-session.ts` — 内联 `readFile` 默认值折成 `readFileOrNull`（接缝形状不变，仍是 `(p) => string | null`）
- `plugin/scripts/effective-capacity-probe.ts` — **finding 未点名的第六条**（`readTextOrNull`，参数名 `file` 使其躲过探针），本次一并收口

**明确不修的（一条，且写明理由）**：
`packages/quay/src/kernel/proc-identity.ts` 的 `defaultReader` 是**内核叶子**，`import-graph-check.ts` 的 kernel boundary
规则禁止 `kernel/` 内任何非 `node:*` 的外部 import，因此内核够不到机制层。该文件头注释已记录「这一份拷贝是结构性强制的、
不是缺失的抽取」，本次在同一处补上指向 `readFileOrNull` 的说明。硬规则 3b 不允许为了消重把 kernel 拖进 mechanism。

**同一份 rationale 里点名的三个同名 `readText` 已复核为不同契约**（⛔ 不并入）：
`task-granularity-advice.ts:110` 返回 `{ok,text,reason}`；`enum-surface-parity-check.ts:475` 返回带 errno code 的
`ReadResult`；`tick-core-static-check.ts:415` 找不到就抛（fail-closed，故意不折叠）。finding 的判断成立。

**判据（可复算）**：对 `plugin/scripts/**` + `packages/**`（排除 node_modules/vendor/dist/archive）做**整函数体形状**
匹配——`try { return fs.readFileSync(<单个标识符>, "utf8") } catch { return null }`（catch 体只有 `return null`）：
- 修复前：**6** 处
- 修复后：**2** 处 —— 新增的共享正本 `gate-script-base.ts:420` + 上条说明的内核强制拷贝 `proc-identity.ts:58`

**ADR-007 暗轴记录**
- L_G archguard: entitySccCount=0 directoryCycleCount=0 scopes=6 evaluated=true（`archguard-runner.ts --root .` exit 0）
- L_D（重复面，即本条 finding 的轴）：同一 null 契约 reader 由 6 份归一为 1 份正本 + 1 份内核强制拷贝

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `read-file-null-fallback-five`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796348300198`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过 —— 形状扫描计数 6 → 2（另 1 处为内核边界强制保留，已写明）；`tsc --noEmit` exit 0；受影响测试 202 + 49 全绿；`import-graph-check.ts` PASS（valueSccs=0 typeSccs=0 reverseEdges=0）
- [x] ⛔ 探针只立案不执行：本任务的复核与修复由派发链（worker）执行，例程未代跑

## Touches
- `plugin/scripts/checker-mutation-check.ts`
- `plugin/scripts/server-restart-inflight-verify.ts`
- `plugin/scripts/verify-plugin-channel-assertions.ts`
- `plugin/scripts/send-to-session.ts`
- `packages/quay/src/kernel/proc-identity.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/effective-capacity-probe.ts`
- `tasks/gap-routine-semantic-dedup-scan-read-file-null-fallback-five.md`

## Blocker

**2026-12-04T15:50:26.204Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
AC1 mutation: packages/quay/scripts/build-dist.mjs hard bound removed => child test exit=1, named=packages/quay/scripts/build-dist.mjs
AC1 restore: packages/quay/scripts/build-dist.mjs restored => child test exit=0
AC1 mutation: packages/quay-native/scripts/build-dist.mjs hard bound removed => child test exit=1, named=packages/quay-native/scripts/build-dist.mjs
AC1 restore: packages/quay-native/scripts/build-dist.mjs restored => child test exit=0
✖ packages/quay/test/npm-pack-e2e.test.mjs (83909.31104ms)
SELFTEST FAIL: f — x
SELFTEST FAIL: bad-1 — first
SELFTEST FAIL: bad-2 — second
SELFTEST FAIL: x — 
ℹ fail 0
✖ failing tests:
✖ packages/quay/test/npm-pack-e2e.test.mjs (83909.31104ms)
- run_id：wk-prod-anchor
