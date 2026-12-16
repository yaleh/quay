---
id: gap-routine-semantic-dedup-scan-runcli-skeleton-pair
title: "semantic-dedup-scan: Same spawnSync/HOME/CODEBUDDY_CONFIG_DIR skeleton,
  but one reads an Options bag and the other module constants — only the
  constants' provenance differs, so par"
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
Same spawnSync/HOME/CODEBUDDY_CONFIG_DIR skeleton, but one reads an Options bag and the other module constants — only the constants' provenance differs, so parameterizing the source is the merge.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797437202012` · ts `2026-12-16T16:06:42.012Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|runcli-skeleton-pair`
- 观测符号：`runCli`
- 涉及文件：
- `plugin/scripts/codebuddy-plugin-channel.ts:195`
- `plugin/scripts/codebuddy-plugin-install.ts:190`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|runcli-skeleton-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T16:06:42.012Z

## 处置记录（复核 + 修掉）
复核结论：finding 属实。两处 `runCli` 的 spawn 体逐字相同（`encoding:'utf8'` + `timeout` + `env:{...process.env, HOME, CODEBUDDY_CONFIG_DIR}`，返回值 `{status, out:stdout+stderr}`），
唯一差异是三个取值的来源（channel 用 `Options` bag，install 用模块常量）——正如 finding 所说，**把来源参数化就是合并**。同族 `resolveCli` 在两处逐字相同（即另立的 `resolvecli-byte-identical-pair`）。

处置（硬规则 5b，不只修被点名的那两个）：按**同一位置谓词**扫 `plugin/scripts` 全部 `.ts/.mjs/.js`
（`spawnSync(` 起 450 字符窗口内同时含 `...process.env` / `HOME` / `CODEBUDDY_CONFIG_DIR`，`HOME` 不带冒号以免漏掉简写形）：

- develop 上命中 **3** 个载体：`codebuddy-plugin-channel.ts`、`codebuddy-plugin-install.ts`、**`codebuddy-mcp-install.ts`（finding 未点名）**
- 修复后命中 **1** 个：`plugin/scripts/codebuddy-host-cli-lib.ts`（唯一实现）
- `function resolveCli(` 私有副本：develop 上 2 个 → 现在 0 个

第三个载体是 5b 的要点：只修被点名的两个，同一 skeleton 仍活在 `codebuddy-mcp-install.ts` 里。它唯一的真实差异（它从 `CONFIG_DIR` 起跑，因为 `mcp add --scope local` 相对 cwd 写）成了 `HostCliScope.cwd` **参数**，⛔ 不是被静默统一；
`out` 仍是 stdout-then-stderr 拼接，`error` 仍保留 spawn error code，所以「根本没跑起来」与「跑了并退非零」仍可区分（硬规则 3b）。
⛔ 明确不并入的三处（契约不同，折进来就是行为变更）：`codebuddy-probe-lib.ts#runCodebuddy`（探针隔离，另把 `CODEBUDDY_BASE_URL` 指到死回环并记录每次调用）、
`host-doctor.ts#run`（通用 wrapper，env 本来就是参数）、`gate-script-base.ts#runCli`（spawn 的是 **node 入口**，返回 argv/exit/streams 供留证）。

实跑判据（都在任务 worktree 内执行）：

- A 位置谓词扫描：`carriers = ['codebuddy-host-cli-lib.ts']`，count=1
- B 三个载体私有体：`grep -c "function runCli(\|function resolveCli("` → 0 / 0 / 0
- C 三个载体都 import 共享模块：`grep -l codebuddy-host-cli-lib.ts` → 三个文件全部命中
- D `node --test plugin/test/codebuddy-host-cli-lib.test.mjs` → tests 9 / pass 9 / fail 0
- E 行为冒烟（无 CLI 的三值态没有被折成 pass）：`codebuddy-plugin-install --verify` → verdict `not-evaluated` exit 3；`codebuddy-plugin-channel --status` → `not-evaluated`；`codebuddy-mcp-install --verify` 正常出 JSON
- F 作用域门：`scripts/test.sh --for-task gap-routine-semantic-dedup-scan-runcli-skeleton-pair --allow-thin` → exit 0，tests 311 / pass 311 / fail 0（新测试在选中的集合里）

复发防护（Effect Prediction 的承载者）：`plugin/test/codebuddy-host-cli-lib.test.mjs` 不只钉契约，还做位置扫描——
注释掩码后枚举 `plugin/scripts` 顶层 + `packages/*/src`，断言命中集合**恰好等于**本模块；正控同时含带冒号与简写两种拼法，负控是仅**提到**该 skeleton 的注释。
私有一份副本重现会直接红掉 suite，而不是等例程下一轮再立案。

## Axis（ADR-007 暗轴）
- L_G archguard-runner: directoryCycles=0 entitySccs=0 evaluated=true scopes=6/6 (exit 0)
- L_D archguard: duplicated-host-cli-spawn-carriers=1 (develop 3 → 1); private-resolveCli-copies=0 (develop 2 → 0)

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `runcli-skeleton-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797437202012`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/codebuddy-host-cli-lib.ts`
- `plugin/scripts/codebuddy-plugin-channel.ts`
- `plugin/scripts/codebuddy-plugin-install.ts`
- `plugin/scripts/codebuddy-mcp-install.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/codebuddy-host-cli-lib.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-runcli-skeleton-pair.md`
