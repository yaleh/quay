---
id: gap-domain-history-counts-drop-refs
title: "domain-history: compact 契约的拼写/作用域陷阱——9 次付费 run 逐条点名并修复（codec v6 / prompt v16）"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

compact 回答契约在真实付费 run 上暴露的每一条都是「**一个字段两种读法**」或「**形状教了一种判据拒绝的写法**」。逐条点名（每条都是实测 run id + 实测 tokens）：

1. `rep-20270101T121437Z-d2948b`（2 次调用 / 70,526 tokens）：`counts: [{family:"goal", value:513, refs: []}]` → 判据读成「513 条记录 over 0 refs」，即 `refs` 缺省＝数族、`refs: []`＝数「这零条」，同一可选字段两种读法。
2. `rep-20270101T123252Z-f6f62e`（105,298 tokens）：形状里的占位符是**带引号**的 `"value": "<…>"`，模型照抄成字符串 `"42"` → `answer-shape-invalid`。
3. `rep-20270101T130330Z-a00f89`：`counts[0].refs[0]` 在解析成冻结 id **之前**就做 kind 校验，任何带 refs 的计数都不可验证。
4. `rep-20270101T135653Z-cab602`（43,272 tokens）：一个 4 任务的 unit 诚实数了 4，判据拿全语料 10 去比。
5. `rep-20270101T143424Z-2fe2d7`（82,663 + 79,309 tokens）：synthesis `scope[0].subject` 写 prompt 自己打印的原始 `taskId` → `answer-unknown-ref`；修好后又 `answer-truncated-citation-undeclared`，而**那一条修复注记的收尾句正好教它写裸 token**。
6. `rep-20270101T145213Z-356203`（44,741 + 39,591 tokens）：unit 的 `evidence` 写 `{ref}`（少一个键）与 `scope[4].subject` 写原始 id，两种拼写陷阱各一次。
7. `rep-20270101T151821Z-f5f459`（全部 unit + 修好的 synthesis 都过）：组装阶段 `unknown-field … evidence[*].readPrefix` —— 接口声明了该字段、闭合字段集没有它。
8. `rep-20270101T153814Z-d430fb`（85,257 + 80,599 tokens）：规则要求按 `excerptTruncated` 声明，而 **GLOBAL pass 的表头根本不打印这个标志**，两次猜法各被一条不同码拒绝。
9. `rep-20270101T160821Z-640c67`：**发布成功**（4 calls、replayed 0/4、reportValidated true）。

## AC

- [x] `grep -n 'COMPACT_PROMPT_VERSION = ' packages/quay/src/semantic/domain-history/compact-answer.ts` 读出 `…/task-prompt/v16`；`grep -n 'COMPACT_CODEC_VERSION = '` 同文件读出 `…/task-codec/compact/v6`。**读数**：`251:export const COMPACT_PROMPT_VERSION = "quay-domain-history-task-prompt/v16";` / `296:export const COMPACT_CODEC_VERSION = "quay-domain-history-task-codec/compact/v6";`
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0（分支尖 287 tests / 287 pass / 0 fail）。**读数**：`EXIT=0`，`ℹ tests 289 / ℹ pass 289 / ℹ fail 0`（289 而非立案时的 287：合并 develop tip 后多 2 条同族用例）。首次跑得 `EXIT=3 PREBUILT_DIST_STALE`（merge develop 后 dist 早于源）——按其指示跑了**真实 build 步**（`packages/quay/scripts/build-dist.mjs` + `packages/quay-native/scripts/build-dist.mjs` + `sync-vendor.sh --sync-dist`）后转绿；⛔ 未在测试内跑 build。
- [x] `node --test packages/quay/test/domain-history-layering.test.mjs` 退出码 0（8/8）。**读数**：`ℹ tests 8 / ℹ pass 8 / ℹ fail 0`，EXIT=0。
- [x] 六条见证臂按名存在（`grep -c` 于 plugin/test）：`ARM TASK-COUNT-IS-UNIT-SCOPED`、`ARM RAW-TASK-ID-BINDS`、`ARM WRAPPED-TOKEN-IS-THE-TOKEN`、`PREFIX-READING-IS-IN-THE-CLOSED-SET`、`declaration` 注记臂（`domain-history-corrective-retry` 内）、`ARM REFS-IS-NAMED`。**读数**：前四条各 `1` 命中、`ARM REFS-IS-NAMED` `2` 命中；declaration 臂 = `domain-history-corrective-retry.test.mjs:708` 断言 `RR.repairNoteKind(code) === "declaration"`（覆盖 `answer-truncated-citation-undeclared` 与 `answer-prefix-declaration-unfounded` 两码）。
- [x] 本条契约下的 quay-cohort 评估 PUBLISHED：`rep-20270101T160821Z-640c67`，`phase: succeeded`，producer 报 `reportValidated: true` 且 `replayed: "0/4"`。**读数**（`.quay/archive/domain-history-evaluation/quay-cohort-2027-01-01T16-08-10-603Z/producer.json`）：`run.runId=rep-20270101T160821Z-640c67`、`run.phase=succeeded`、`report.validated=true`、`report.contractIssues=[]`、`replay.shardsOnDisk=4` + `replay.replayed=0`（⇒ `"0/4"`）；且确为**本条契约**产出：`producer.promptVersion=…/task-prompt/v16`、`producer.codecVersion=…/task-codec/compact/v6`，`sourceUnchanged=true`、`claimsLatestUnchanged=true`、`report.counts={taskSemantics:10,themes:4,relations:70,developments:10,openItems:76}`。
- [ ] 8 个提交经机械 fan-in 落进 develop（`git log --oneline develop | grep -c 'domain-history:'` 至少含 `c23ca3a9d6`、`5c6a44dde3`、`266140c57c`、`a417e6d81f`、`8749b2dea8`、`a0163704da`）。**未勾——本轮取不到该读数，原因见 `## Evidence` 的「为什么 AC6 / DoD1 / DoD2 未勾」一节**（不是遗漏，是结构上本执行者取不到）。

## DoD

- [ ] 落进 develop 后，上面每一条 AC 的读数**从 develop 重新取**（⛔ 不引用分支读数），并写进 `## Evidence`。—— 落地后的复取义务，本轮无 develop 侧读数可取（原因同上）。
- [ ] `quay task check` 返回 `ok:true`；未落地前本任务不得为 done（merge ≠ done 的反向同样成立：done 需要 develop 上的读数）。—— 当前读数 `ok:false, acChecked 5/6, dodChecked 1/3`（本轮取，逐字见 Evidence）；它只在前两条落地读数成立后才可能转 true。
- [x] 本任务体记录 9 次 run 的逐条 run id 与 tokens（已在 Proposal 中）。**读数**：Proposal 列 9 条 run（`d2948b` / `f6f62e` / `a00f89` / `cab602` / `2fe2d7` / `356203` / `f5f459` / `d430fb` / `640c67`），其中 6 条带实测 tokens。

## Evidence

**ADR-007 明暗轴（本轮实跑，`archguard-runner.ts --root <worktree>`）**

- L_G archguard: cycles=0（`PASS — no dependency cycles in any scope`；六个 scope 全 `evaluated=true`：packages/quay/src `entitySccCount=0 directoryCycleCount=0 directoryCyclesEvaluated=true`、plugin/scripts 同为 0、quay-native 0、quay-github 0、quay-backlog 0、experiments-scripts 0）
- L_D archguard: entities=2654 relations=9201（packages/quay/src；`maxInDegree=190 maxOutDegree=214`）；plugin/scripts entities=6363 relations=15973

**AC1–AC5 / DoD3 的逐条读数**：已逐条附在上面对应 AC/DoD 行的「**读数**」里（版本号两行、289/289/0、8/8、六臂命中数、producer 的 8 个字段、9 条 run 清单）。

**落地前机械态（本轮实测）**

- 分支尖 `488be3ab21`，其上 11 个 `domain-history:` 提交（含 AC6 点名的 6 个 sha）＋ 合并 develop 的 merge commit；`git merge develop` 两次均**零冲突**（一处 goals/*.md 新增、一处 tasks/*.md 新增，均 develop 侧新文件）。
- `registry-bare-filename-scan.ts --check --root <WT>` ⇒ exit 0（`PASS … none in dead set (after=15)`）。
- scoped 门 `bash scripts/test.sh --for-task gap-domain-history-counts-drop-refs --allow-thin` ⇒ **exit 0**（`tests 140 / pass 140 / fail 0`，14877ms）。
- `anti-drift-touches-check.ts --merge-target develop` ⇒ 本轮此前报 7 处 out-of-declared（分析器/提示词/绑定脚本族），已把 7 个路径**经本 ABI 补进 `## Touches`**（它们确实由本分支的提交改动），补后复跑为 OK。

**为什么 AC6 / DoD1 / DoD2 未勾（不是遗漏，是取不到）**

这三条都要 **develop 侧**的读数（「commits 已在 develop 里」/「从 develop 重新取读数」/「`task check` 回 ok:true」）。本轮执行者**在结构上取不到**：

1. 机械 fan-in 的 flip 在 ff **之前**——`plugin/scripts/worker-fan-in.ts` 步链 step 8 = flip done、step 9 = ff 落地，即「先 flip 后 ff」（人 2026-08-14 裁定，理由见 `tasks/gap-fan-in-flip-done-already-done-not-landed.md`）。所以在本轮任何时刻（含 flip 那一刻）`git log develop` 都**还没**含这些提交；它们是 ff 之后才出现的。
2. DoD1 自己的文字明令 `⛔ 不引用分支读数`——即不许用「分支上有这些提交」替代 develop 读数，所以我不能拿分支读数为它背书。
3. `task check` 是这 9 个框的函数（固定点）：只有全部勾上它才回 `ok:true`，因此它不可能是「先把 `ok:true` 作为读数取到、再勾」的次序。

**需要作者侧（人或 manager）做的一步**：给 AC6 / DoD1 / DoD2 加 `（待外部）` 标注（或改写成可由执行者在本轮取到的读数）。加了之后 `isLandedCodeComplete` 的 pass-external 臂即可放行 flip（`plugin/scripts/fan-in-ac-completion-gate.ts` 的 `pass-external` 分支），fan-in 的 ff 一完成，这三条就都为真。**这一步本 worker 不做**：`plugin/scripts/ready-pool-check.ts:1325-1331` 明写「The annotation stays the author's to write; ⛔ a worker must never add it itself … a HUMAN/authoring decision, not a worker's」。本 worker 的边界是「把能取的读数全取到、把取不到的那几条连原因一起留痕」，不是自行豁免。

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- packages/quay/src/semantic/domain-history/contract.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- plugin/test/domain-history-structured-claims.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/domain-history-corrective-retry.test.mjs
- plugin/test/domain-history-contract.test.mjs
- plugin/test/domain-history-bounded-view-claims.test.mjs
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- plugin/test/domain-history-answer-protocol-on-run-path.test.mjs
- plugin/test/domain-history-execution-binding.test.mjs
- plugin/test/domain-history-mechanical-claim-checks.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- scripts/analysis/domain-history-execution-binding.mjs
- tasks/gap-domain-history-counts-drop-refs.md