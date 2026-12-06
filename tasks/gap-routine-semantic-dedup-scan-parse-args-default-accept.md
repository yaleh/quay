---
id: gap-routine-semantic-dedup-scan-parse-args-default-accept
title: "semantic-dedup-scan: The 23 non-canonical parseArgs are thin adapters
  (zero hand-rolled token loops), but 7 specs OMIT the unknown key and therefore
  inherit the default 'accept' at"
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
The 23 non-canonical parseArgs are thin adapters (zero hand-rolled token loops), but 7 specs OMIT the unknown key and therefore inherit the default 'accept' at gate-script-base.ts:179, where a typo'd `--flag VALUE` is silently stored AND its next token consumed (gate-script-base.ts:215-217) — the exact token-eating hazard; a further 58 files hand-scan argv outside the ratchet's module-level-symbol predicate.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796348300198` · ts `2026-12-04T01:38:20.198Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`parseArgs`、`baseParseArgs`
- 涉及文件：
- `plugin/scripts/gate-script-base.ts:175`
- `plugin/scripts/perfile-failure-rate.ts:281`
- `plugin/scripts/psi-window-join.ts:156`
- `plugin/scripts/self-report-vocab-check.ts:139`
- `plugin/scripts/psi-failure-correlation-check.ts:200`
- `plugin/scripts/workflow-invariant-ownership.mjs:30`
- `plugin/scripts/workflow-metadata-conformance.mjs:712`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-04T01:38:20.198Z

## Disposition
复核 + 处置（2026-12-04，dispatch 链 worker session；产出提交 `9d0ca2df8`）：

**读数（同一谓词，before/after）** — 谓词 = 「`plugin/scripts` 下每个 `baseParseArgs(...)` 调用的 spec 对象是否显式声明 `unknown:` 或 `strict:`」，在注释掩码后的 code-only 文本上取 spec 对象的最后一个顶层 `{...}`。
- 修复前：**29 个调用点，6 个缺键**；修复后：**29 个调用点，0 个缺键**（28 个显式 `unknown:` + 1 个 `strict: true`）。
- 6 个缺键文件与 finding 点名集合逐个吻合：perfile-failure-rate / psi-window-join / self-report-vocab-check / psi-failure-correlation-check / workflow-invariant-ownership / workflow-metadata-conformance。第 7 个点名文件 `gate-script-base.ts:179` 是**默认值本身**（不是缺键的 spec），故不当作第 7 个 spec 修。

**修法（requested action = merge）**：6 个 spec 显式声明 `unknown: "reject"`，与族内既有 22 个显式 spec 同口径；默认值 `"accept"` **保留**（该解析器是导出面、有 out-of-tree 调用者），因此「必须显式」这一属性由**棘轮**钉死而不是靠改默认 —— `plugin/test/gate-script-base-adoption.test.mjs` 新增 family-wide 扫描：plugin/scripts 下任何新 spec 漏写该键即红，且带负控制（注释里提到该键不算声明，硬规则 2）与非空转下限（调用点数 <20 即红）。

**端到端实测（同一条 argv：旧代码 = 主检出 / 新代码 = 本 worktree）**
| argv | 旧 | 新 |
|---|---|---|
| `perfile-failure-rate --rrot /tmp` | exit 0，静默忽略 typo，改读 `<repo>/.quay/verification-round.jsonl`（替换了用户没给的值） | exit 2 `unknown argument: --rrot` |
| `psi-window-join --rum-id abc --file x` | exit 2 但报文 `--run-id and --file are required`（用户给了 `--rum-id`，值被吞后按「没给」报错） | exit 2 `unknown argument: --rum-id` |
| `workflow-metadata-conformance --jsn --json` | exit 0 且输出人读报告（`--json` 被当作 `--jsn` 的值吞掉，机器消费方拿到非 JSON） | exit 2 `unknown argument: --jsn` |
| `workflow-invariant-ownership <manifest> --require-manifes` | 正常出 JSON 判定（调用者要求的检查被静默丢弃） | exit 2 `unknown argument: --require-manifes` |
| `self-report-vocab-check --stte <file>` | 接受 typo，改读写默认 `<root>/.quay/self-report-vocab-state.json` | exit 2 `unknown argument: --stte` |
| `psi-failure-correlation-check --sourc passive` | 接受 typo，`--source` 保持默认 | exit 2 `unknown argument: --sourc` |

**棘轮可证伪**：删掉任一 spec 的 `unknown: "reject"` ⇒ family-wide 测试红（实测：从 psi-window-join 删键后 1 fail / 23 pass），恢复后绿（24 pass）。
**测试**：相关 8 个测试文件 `node --test` = 192 pass / 0 fail；experiments 侧两个 mirror 测试 = 34 pass / 0 fail（两个 `.mjs` 在 experiments 下是 symlink 到 plugin/scripts，故无需第二份改动）。

**未处置项（如实记录，⛔ 不当作已修）**：finding 末句「a further 58 files hand-scan argv outside the ratchet's module-level-symbol predicate」是**另一个面**（文件级 argv token 比较、且不声明模块级 `parseArgs`），不在本 finding 点名的 7 个 spec 之内。用本仓库棘轮自己的结构谓词（`=== "--x"` / `case "--x"` / `startsWith("--")`，注释掩码后）在同一棵树上数到 **123 个文件**，与 58 对不上；抽 12 条核对都是真 argv 扫描（如 `ac61-staleness-disposition-check.ts:279`、`audit-independence-check.ts:214`、`cap-from-gate.ts:452`）。⇒ 它的量纲与 58 不一致，需要自己的仪器与判据，本任务不冒充已修。

ADR-007 暗轴读数：
- L_G archguard: directoryCycleCount=0, entitySccCount=0, evaluated=true across 6 scopes (`archguard-runner --root .` exit 0, 2026-12-04)

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `parse-args-default-accept`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796348300198`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/perfile-failure-rate.ts`
- `plugin/scripts/psi-window-join.ts`
- `plugin/scripts/self-report-vocab-check.ts`
- `plugin/scripts/psi-failure-correlation-check.ts`
- `plugin/scripts/workflow-invariant-ownership.mjs`
- `plugin/scripts/workflow-metadata-conformance.mjs`
- `plugin/test/gate-script-base-adoption.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-parse-args-default-accept.md`

## Blocker

**2026-12-04T15:50:26.163Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (15/651 files) — recovery exhausted at floor concurrency 16 — no declared rung produced a complete verdict (16); needs a code/config fix, see plugin/scripts/full-suite-runner.ts
- run_id：wk-prod-anchor
