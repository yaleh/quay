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
- 修复后：**2** 处 —— 新增的共享正本 `gate-script-base.ts:437` + 上条说明的内核强制拷贝 `proc-identity.ts:57`

**ADR-007 暗轴记录**
- L_G archguard: entitySccCount=0 directoryCycleCount=0 scopes=6 evaluated=true（`archguard-runner.ts --root .` exit 0；`.archguard/metrics-history.jsonl` 末条 2026-12-04T02:09:22Z / commitSha 2ef85bc / evaluated=true。⛔ 本轮未重跑：本机 PATH 上没有 archguard CLI，runner 会 fail-closed，故保留上一条**已 evaluated 的真实读数**而不伪造新读数）
- L_D（重复面，即本条 finding 的轴）：同一 null 契约 reader 由 6 份归一为 1 份正本 + 1 份内核强制拷贝

## Evidence（2026-12-07 本轮复核，读数逐条实跑）

- **形状扫描（判据）**：`plugin/scripts/**` + `packages/**`（排除 node_modules/vendor/dist/archive），整函数体匹配
  `try { return fs.readFileSync(<ident>, "utf8") } catch { return null }`。
  - 修复前（主检出，代码与 develop 同版）：**6** 个唯一站点 —— `checker-mutation-check.ts:194`、`effective-capacity-probe.ts:243`、
    `server-restart-inflight-verify.ts:151`、`verify-plugin-channel-assertions.ts:118`、`send-to-session.ts:152`（内联 `readFile` 默认值）、
    `proc-identity.ts:51`。
  - 修复后（worktree）：**2** —— `gate-script-base.ts:437`（新增共享正本）+ `proc-identity.ts:57`（内核边界强制保留，已写明理由）。
- **scoped gate**：`bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-read-file-null-fallback-five --allow-thin`
  → **exit 0**，`tests 296 / pass 296 / fail 0`；其中 `import-graph-check` **PASS — valueSccs=0 typeSccs=0 reverseEdges=0**（同一份 scoped 门输出内实测）。
- **前置与上一轮红**：本轮第一次跑该门 exit=3 且 **0 tests 跑**，原因是 `PREBUILT_DIST_STALE`（dist 早于 `.ts` 源）。
  在 worktree 内按脚本自报重建（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`）后重跑得上述绿读数；
  `dist/` 为 gitignored 产物，不进本任务 diff。上一轮 Blocker 里的 `packages/quay/test/npm-pack-e2e.test.mjs` 红**本轮未复现**。
- **`tsc --noEmit`**：worktree 内 exit 0。⛔ 其 `include` 只覆盖 `packages/**/src|bin`，**结构上不覆盖 `plugin/scripts/**`**
  （同一事实已记录于 `goal-driver.ts:1061`）⇒ 对 6 个机制层文件它不是证据；机制层证据是上面的 scoped gate。
- **anti-drift**：`anti-drift-touches-check.ts --task … --worktree … --merge-target develop` → `7 actual file(s), all within declared Touches`，exit 0。
- **上一轮 Blocker 的处置**：其 `- 未落地原因：step=scoped-gate` 的根因即上述 `PREBUILT_DIST_STALE`（0 tests 跑，不是判据红）；
  该记录随本轮绿读数失效，已从任务体移出（历史在 git 里可查）。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `read-file-null-fallback-five`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796348300198`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过 —— 形状扫描计数 **6 → 2**（2 = 1 份共享正本 + 1 份内核边界强制保留，已写明）；worktree `tsc --noEmit` exit 0（仅覆盖 `packages/**`，机制层见 scoped gate）；scoped gate **296/296 全绿**；`import-graph-check.ts` PASS（valueSccs=0 typeSccs=0 reverseEdges=0）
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

**2026-12-06T20:22:38.036Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: PASS: 1 delta task file(s) + neighbours (2 task(s) total) — no split-or-commit violation attributable to this delta (base develop); the whole-store pass remains at the full-tier gate.
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
- run_id：wk-prod-anchor
- session_id：c414eafe-5c35-48b3-8348-468b9eb3b0af
