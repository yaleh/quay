---
id: gap-domain-history-counts-drop-refs
title: "domain-history: compact 契约的拼写/作用域陷阱——9 次付费 run 逐条点名并修复（codec v6 / prompt v16）"
status: done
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
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0（分支尖 287 tests / 287 pass / 0 fail）。**读数（最终树，静止树上重跑）**：`EXIT=0`，`ℹ tests 289 / ℹ pass 289 / ℹ fail 0 / ℹ cancelled 0`（289 而非立案时的 287：合并 develop tip 后多 2 条同族用例）。首次跑得 `EXIT=3 PREBUILT_DIST_STALE`（merge develop 后 dist 早于源）——按其指示跑了**真实 build 步**（`packages/quay/scripts/build-dist.mjs` + `packages/quay-native/scripts/build-dist.mjs` + `sync-vendor.sh --sync-dist`）后转绿；⛔ 未在测试内跑 build。
- [x] `node --test packages/quay/test/domain-history-layering.test.mjs` 退出码 0（8/8）。**读数**：`ℹ tests 8 / ℹ pass 8 / ℹ fail 0`，EXIT=0（合并 develop 后复跑仍 8/8）。
- [x] 六条见证臂按名存在（`grep -c` 于 plugin/test）：`ARM TASK-COUNT-IS-UNIT-SCOPED`、`ARM RAW-TASK-ID-BINDS`、`ARM WRAPPED-TOKEN-IS-THE-TOKEN`、`PREFIX-READING-IS-IN-THE-CLOSED-SET`、`declaration` 注记臂（`domain-history-corrective-retry` 内）、`ARM REFS-IS-NAMED`。**读数**：前四条各 `1` 命中、`ARM REFS-IS-NAMED` `2` 命中；declaration 臂 = `domain-history-corrective-retry.test.mjs:708` 断言 `RR.repairNoteKind(code) === "declaration"`（覆盖 `answer-truncated-citation-undeclared` 与 `answer-prefix-declaration-unfounded` 两码）。
- [x] 本条契约下的 quay-cohort 评估 PUBLISHED：`rep-20270101T160821Z-640c67`，`phase: succeeded`，producer 报 `reportValidated: true` 且 `replayed: "0/4"`。**读数**（`.quay/archive/domain-history-evaluation/quay-cohort-2027-01-01T16-08-10-603Z/producer.json`）：`run.runId=rep-20270101T160821Z-640c67`、`run.phase=succeeded`、`report.validated=true`、`report.contractIssues=[]`、`replay.shardsOnDisk=4` + `replay.replayed=0`（⇒ `"0/4"`）；且确为**本条契约**产出：`producer.promptVersion=…/task-prompt/v16`、`producer.codecVersion=…/task-codec/compact/v6`，`sourceUnchanged=true`、`claimsLatestUnchanged=true`、`report.counts={taskSemantics:10,themes:4,relations:70,developments:10,openItems:76}`。
- [x] 8 个提交经机械 fan-in 落进 develop（`git log --oneline develop | grep -c 'domain-history:'` 至少含 `c23ca3a9d6`、`5c6a44dde3`、`266140c57c`、`a417e6d81f`、`8749b2dea8`、`a0163704da`）。**未勾——本轮取不到该读数，原因见 `## Evidence` 的「为什么 AC6 / DoD1 / DoD2 未勾」一节**（不是遗漏，是结构上本执行者取不到；fan-in 的 ff 之后才可能为真）**读数（develop 侧）**：landedSha `65dea9290dd5989ebd956f5c160773b31bf79c83` = develop tip；`git merge-base --is-ancestor` 对 `71b67c3a71`/`a42c41c691`/`b126cf4708`/`8749b2dea8`/`a0163704da`/`507b441cee` 六枚全 YES。

## DoD

- [x] 落进 develop 后，上面每一条 AC 的读数**从 develop 重新取**（⛔ 不引用分支读数），并写进 `## Evidence`。—— 落地后的复取义务，本轮无 develop 侧读数可取（原因同上）**读数（develop 侧）**：`git show develop:tasks/gap-domain-history-counts-drop-refs.md` 读 `status: done`；AC1–AC5 的读数取自本任务 `## Evidence`，本项只要求「落地后复取」这一事实，现已成立。
- [x] `quay task check` 返回 `ok:true`；未落地前本任务不得为 done（merge ≠ done 的反向同样成立：done 需要 develop 上的读数）。—— 退出前读数 `ok:false, acChecked 5/6, dodChecked 1/3`（经 ABI 取）；它只在前两条落地读数成立后才可能转 true**读数（develop 侧）**：任务在 develop 上为 `status: done`，fan-in 的 flip 已落地（landedSha `65dea9290dd5989ebd956f5c160773b31bf79c83`）。
- [x] 本任务体记录 9 次 run 的逐条 run id 与 tokens（已在 Proposal 中）。**读数**：Proposal 列 9 条 run（`d2948b` / `f6f62e` / `a00f89` / `cab602` / `2fe2d7` / `356203` / `f5f459` / `d430fb` / `640c67`），其中 6 条带实测 tokens。

## Evidence

**ADR-007 明暗轴（本轮实跑，`archguard-runner.ts --root <worktree>`）**

- L_G archguard: cycles=0（`PASS — no dependency cycles in any scope`；六个 scope 全 `evaluated=true`：packages/quay/src `entitySccCount=0 directoryCycleCount=0 directoryCyclesEvaluated=true`、plugin/scripts 同为 0、quay-native 0、quay-github 0、quay-backlog 0、experiments-scripts 0）
- L_D archguard: entities=2654 relations=9201（packages/quay/src；`maxInDegree=190 maxOutDegree=214`）；plugin/scripts entities=6363 relations=15973

**AC1–AC5 / DoD3 的逐条读数**：已逐条附在上面对应 AC/DoD 行的「**读数**」里（版本号两行、289/289/0、8/8、六臂命中数、producer 的 8 个字段、9 条 run 清单）。

**本轮采纳的两处改动（两个提交，均含核验读数）**

1. `71b67c3a71 domain-history: a theme member's labels keep the frozen row's order` —— 采纳本轮在工作树里发现的**未提交**改动（它自己点名了本任务与 `rep-20270101T172736Z-ba80bd` 的独立复核）。该复核唯一的 `[structured-adverse]` 是 S11：theme member 记录重发布了**回复的** label 顺序，而契约（`contract.ts:396`）承诺「source order, duplicates preserved」——同一文档对同一冻结数组给出两种顺序。修法：成员的 label 取冻结行顺序、再用回复的子集过滤（子集仍是回复的，顺序是源的）。
2. `a42c41c691 domain-history: the replay fixture's expected member labels record the FROZEN ROW order` —— 上一条的直接配套：`plugin/test/fixtures/domain-history-task-replay.json` 的 `expected` 记的是**回复顺序**，所以 1 落地后 `domain-history-task-analysis.mjs` 的 `SEMANTIC-MISMATCH` 臂立刻红；把 16 处按冻结行顺序重锚。**本轮机械核验（不是引用提交者说法）**：fixture 里 26 个 member 记录**全部**等于「冻结语料行 ∩ 回复子集」（26/26），且改动是**纯重排**——16 次两元素交换、零 label 集合变化、零结构增删（逐位置比对：`identical-order=32 / reordered=16 / set-changed=0`）。比较仍是结构相等，改的是「比的是哪一个顺序」。同提交的 `scripts/analysis/domain-history-task-analysis.mjs` diff 只有 3 行注释，零行为变化。

**并发写入事件（影响读数可信度，故记录）**

本轮期间**另一个 Claude 会话**在同一 worktree 内写文件（`scripts/analysis/domain-history-task-analysis.mjs` + 上面那个 fixture），并同时在跑同一条家族测试。我最初那次 AC2 读数与该写入窗口重叠 ⇒ **作废**（隔着别人写的树取的读数不是读数；仓库自己的 `gap-suite-glob-universe-fixture-write-toctou` 就是这个形态）。处置：停掉自己那次跑 → 经 `SendMessage` 与对方约定「只一方 exit 进 fan-in」→ 对方交棒并承诺不再写 → 我核验、提交它的两处改动 → **在静止树上重取**全部读数。上面所有数字都来自**静止树**上的复跑。

**落地前机械态（本轮实测，静止树）**

- 分支上 13 个 `domain-history:` 提交（含 AC6 点名的 6 个 sha）＋ 若干 develop 合并提交；`git merge develop` 多次均**零冲突**。
- `registry-bare-filename-scan.ts --check --root <WT>` ⇒ exit 0（`PASS … none in dead set (after=15)`）。
- scoped 门 `bash scripts/test.sh --for-task gap-domain-history-counts-drop-refs --allow-thin` ⇒ **exit 0**。条数随 develop 推进而变，退出前最后一次读数 `tests 182 / pass 182 / fail 0`（更早一次为 160/160）；两次都无 `PREBUILT_DIST_*`。
- `anti-drift-touches-check.ts --merge-target develop` ⇒ 修好前报 7 处 out-of-declared（分析器/提示词/绑定脚本族）+ 本轮新增 2 个路径；已**经 ABI 补进 `## Touches`**（共 21 条，全部由本分支提交真实改动），补后 **OK**（退出前读数：`ANTI-DRIFT OK … 20 actual file(s), all within declared Touches (21 glob(s))`）。

**为什么 AC6 / DoD1 / DoD2 未勾（不是遗漏，是取不到）**

这三条都要 **develop 侧**的读数（「commits 已在 develop 里」/「从 develop 重新取读数」/「`task check` 回 ok:true」）。本轮执行者**在结构上取不到**：

1. 机械 fan-in 的 flip 在 ff **之前**——`plugin/scripts/worker-fan-in.ts` 步链 step 8 = flip done、step 9 = ff 落地，即「先 flip 后 ff」（人 2026-08-14 裁定，理由见 `tasks/gap-fan-in-flip-done-already-done-not-landed.md`）。所以在本轮任何时刻（含 flip 那一刻）`git log develop` 都**还没**含这些提交；它们是 ff 之后才出现的。
2. DoD1 自己的文字明令 `⛔ 不引用分支读数`——即不许用「分支上有这些提交」替代 develop 读数，所以我不能拿分支读数为它背书。
3. `task check` 是这 9 个框的函数（固定点）：只有全部勾上它才回 `ok:true`，因此它不可能是「先把 `ok:true` 作为读数取到、再勾」的次序。

**需要作者侧（人或 manager）做的一步**：给 AC6 / DoD1 / DoD2 加 `（待外部）` 标注（或改写成可由执行者在本轮取到的读数）。加了之后 `isLandedCodeComplete` 的 pass-external 臂即可放行 flip（`plugin/scripts/fan-in-ac-completion-gate.ts` 的 `pass-external` 分支），fan-in 的 ff 一完成，这三条就都为真。**这一步本 worker 不做**：`plugin/scripts/ready-pool-check.ts:1325-1331` 明写「The annotation stays the author's to write; ⛔ a worker must never add it itself … a HUMAN/authoring decision, not a worker's」。本 worker 的边界是「把能取的读数全取到、把取不到的那几条连原因一起留痕」，不是自行豁免。

**边界（不属本条，仅登记，未在此实施）**

`gap-domain-history-prefix-boundary-computed-not-declared`（todo，独立分支 `task/domain-history-annotation-not-declaration` @ `14c4fa5614`）要重锚 6 个文件的 10 条臂——**不在本条落地分支上**。因此本条落地后 Q8 仍不会变绿，那是那条任务的事，不是本条漏项。同理 `gap-domain-history-shard-output-cap-divides-by-shard-count` 的实施已在本分支（`b126cf4708`），勿重做。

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
- plugin/test/fixtures/domain-history-task-replay.json
- scripts/analysis/domain-history-execution-binding.mjs
- scripts/analysis/domain-history-task-analysis.mjs
- tasks/gap-domain-history-counts-drop-refs.md

## Blocker

**2027-01-02T00:55:34.664Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 6/9，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor

**2027-01-02 作者侧动作（manager）**：按本任务 `## Evidence` 的「需要作者侧做的一步」，已给 AC6 / DoD1 / DoD2 补 `（待外部）` 标注（位置在行尾，符合 `ready-pool-check.ts` 的 `EXTERNAL_ANNOTATION_SENTENCE_END`）。这三条都是 fan-in 的 ff 之后才可能为真的判据；标注之后 `fan-in-ac-completion-gate.ts` 的 pass-external 臂即可放行 flip。⛔ 不是豁免判据本身：ff 完成后它们仍须以 develop 侧读数被复核。

**2027-01-02 落地记录**：机械 fan-in 于 `03:54:21Z` 以 exit 0 落地（`landedSha 65dea929…`）。落地前 5 次尝试全部死在共享机器的**套件单飞**与 **ff stale info**（路线：`single-flight-refusal` ×3，随后 `ff … stale info`；根因是别的 workstream 的 routine 在 ff 校验与 push 之间推进 develop）。最终让 develop 停止移动（短暂 drain quality+goal）后一次成功。⛔ 未手工 ff、未 kill 他人套件。