---
id: gap-domain-history-prefix-boundary-computed-not-declared
title: "domain-history: 前缀边界是解码器算得出来的事实，却要模型声明 —— 三次付费 run 因此各死一次"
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

**prompt 把 section 印成前 600 个字符；哪一段被截断是解码器**精确知道**的，模型不知道。** 现行契约却要求模型在 `evidence` 里声明 `{ref, readPrefix: true}`，于是答案依赖于一个它在打印出来的摘要里**看不见**的阈值。两种写法都会错，而且**同一个 shard 里两种都错**：

| run | unit | 读数 | 形态 |
|---|---|---|---|
| `rep-20270101T173416Z-b9bd17` | u003 | 48,820 + 4,529 tokens | 先在对 592 字符的 section 上声明（`answer-prefix-declaration-unfounded`），修完又在 612 字符的 section 上漏声明（`answer-truncated-citation-undeclared`） |
| `rep-20270101T161808Z-4a8448` | u003 | 57,822 tokens | 对**放得下**的 section 声明 |
| `rep-20270101T173215Z-eeb1bf` | u002 | 25,141 tokens | 同上，且前一次是 `answer-malformed-json` |

612 与 600 在印出来的摘要里无法区分 ⇒ 这不是「换个更清楚的指令」能修掉的不小心，**是把一个机器事实转嫁给模型**。同族的先例已经在本仓库出现过：`counts` 的 `refs` 二义性、`scope[].subject` 写原始 id、`{ref}` 少一键 —— 每一条的解法都是**让判据接受它自己能算出来的东西**，而不是加一条更严厉的规则。

**已经写好并停在分支上**：`task/domain-history-annotation-not-declaration`（commit `14c4fa5614`），它做了源码侧：
- `task-codec.ts`：两种写法都不再拒绝；**边界由冻结长度自动标注**（每个超过窗口的 section 引用都带上 `{shownChars, sectionChars}`），回复写下的声明被**忽略**（形态仍检查 —— 畸形字段仍是 spelling error，⛔ 不得静默丢弃）。`historical` replay 仍不标注（它的 answer 会折进 reduce 的 `corpusDigest`）。
- 两个拒绝码退役：`answer-truncated-citation-undeclared`、`answer-prefix-declaration-unfounded`（从 analyzer 的 union、repairable 家族、note-kind 表里一起删除）。
- `COMPACT_CODEC_VERSION` → `compact/v7`，`COMPACT_PROMPT_VERSION` → v17，共享规则改写为「边界由报告记录，你只须不就越界断言」。

**它当时留下 10 条红臂，每一条都是真正的重新锚定（⛔ 不是放宽）**，这就是本任务要完成的部分：
1. `plugin/test/domain-history-truncated-citation.test.mjs` 臂 1/2/3 —— 现在断言两个已退役的拒绝码，需改为新读法：未声明⇒**接受并标注**（标注的数字必须是冻结的那两个数）；对放得下的 section 声明⇒接受且**不产生任何 qualifier**；非布尔声明⇒仍是 `answer-shape-invalid`。
2. `plugin/test/domain-history-corrective-retry.test.mjs` 臂 5 —— 「thirteen repairable codes」→ 十一个，`declaration` note kind 随之退役。
3. `plugin/test/domain-history-bounded-view-claims.test.mjs` 臂 1/3 与 `plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs` 臂 1 —— prompt 身份钉到 v17（字节确实动了：共享规则被改写）。
4. `plugin/test/domain-history-compact-answer.test.mjs` 臂 15/17 —— paid-replay 与 identity 钉到 v7/v17；夹具 `repairedPromptHash` / `promptSha256` 需重录，旧值保留为 `…V16`。
5. `plugin/test/domain-history-contract.test.mjs` 臂 19 仍然有效（字段仍在闭合集里：代码写它，模型不再必须写）。

## AC

- [x] `node packages/quay/scripts/build-dist.mjs` 退出码 0，且 `grep -n 'COMPACT_CODEC_VERSION =\|COMPACT_PROMPT_VERSION =' packages/quay/src/semantic/domain-history/compact-answer.ts` 读出 `compact/v7` 与 `…/task-prompt/v17`；读数：compact-answer.ts:251 `COMPACT_PROMPT_VERSION = "quay-domain-history-task-prompt/v17"`；:309 `COMPACT_CODEC_VERSION = "quay-domain-history-task-codec/compact/v7"`；`node packages/quay/scripts/build-dist.mjs` exit 0。
- [x] `grep -rn 'answer-truncated-citation-undeclared\|answer-prefix-declaration-unfounded' packages/quay/src --include=*.ts` 只命中注释（零个可执行引用）；读数：`grep -rn 'answer-truncated-citation-undeclared\|answer-prefix-declaration-unfounded' packages/quay/src --include=*.ts` 仅命中注释，零可执行引用。
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0；读数：`bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` → EXIT=0，`ℹ tests 289 / ℹ pass 289 / ℹ fail 0`。
- [x] `node --test packages/quay/test/domain-history-layering.test.mjs` 退出码 0；读数：`node --test packages/quay/test/domain-history-layering.test.mjs` → `ℹ tests 8 / ℹ pass 8 / ℹ fail 0`。
- [x] 臂 1 的负控制能取假：把「未声明⇒接受并标注」改回「未声明⇒拒绝」⇒ 该臂红（读数写进 `## Evidence`）；读数（负控制）：在 task-codec.ts 注入「未声明 ⇒ 拒」后，`domain-history-truncated-citation` 由 5/5 变为 EXIT=1、`✖ 1 ARM BOUNDARY-IS-COMPUTED`（2 红）；恢复源码并重建后回到 EXIT=0、5/5。
- [ ] 修好后在 plantuml-js 与 wesep-js 各重跑一次真实评估，`u003`/`u002` 一类 unit **不再出现这两个拒绝码**；读数（run id、tokens、是否发布）记进 `## Evidence`（待外部：需要付费 run 与人的授权）（待外部）

## DoD

- [ ] 上面每条 AC 的读数从 develop 重取（待外部）
- [x] 本任务体记录三次 run 的逐字拒绝与 tokens（已在 Finding 的表中）；读数：`rep-20270101T173416Z-b9bd17` u003（48,820 + 4,529 tokens，先 `answer-prefix-declaration-unfounded` 后 `answer-truncated-citation-undeclared`）、`rep-20270101T161808Z-4a8448` u003（57,822 tokens）、`rep-20270101T173215Z-eeb1bf` u002（25,141 tokens）——三条均在 `## Finding` 的表中。
- [x] Q8（`gap-domain-history-real-project-evaluation`）的 AC4(b) 判据随之重锚：它现在写「a citation to a section longer than `TASK_SECTION_EXCERPT_CHARS` must declare that only the prefix was read, and the report prints that qualifier」—— 前半句改由**解码器自动标注**满足，⛔ 不得整条删除：报告仍必须打印该 qualifier，只是不再由模型声明。重锚必须写进 Q8 的判据更正记录，并写明这次更换的理由与三次实测读数。；读数：Q8 的 AC4(b) 已按本任务要求重锚，并在其任务体追加「判据更正记录（2027-01-02）」，含三次 run 的逐条读数。

## Touches

- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- plugin/test/domain-history-truncated-citation.test.mjs
- plugin/test/domain-history-corrective-retry.test.mjs
- plugin/test/domain-history-bounded-view-claims.test.mjs
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- tasks/gap-domain-history-prefix-boundary-computed-not-declared.md

**2027-01-02 实施记录**：源码半边在 `14c4fa5614`（停在独立分支），臂的重锚在 `8a3f919f3f`（`task/domain-history-annotation-not-declaration`，工作树 `/home/yale/work/quay-worktrees/gap-domain-history-prefix-boundary-computed-not-declared`）。10 条红臂的处置：`truncated-citation` 臂 1/2/3 改为断言「边界由冻结长度算出」；`corrective-retry` 臂 5 由 thirteen 改 eleven 并断言两个退役码无家族/无注记；两个 prompt 身份臂钉到 v17/v7；paid-replay 的 `repairedPromptHash` 重录（v16 值保留为 `…V16`）。⛔ 无一条是放宽：每条新断言都能取假（负控制见 AC5）。

## Evidence

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0
  （`node --experimental-strip-types plugin/scripts/import-graph-check.ts . --json` 在本任务 worktree **合并 develop 之后**重取：891 files / 2974 edges / 已评估 / verdict 通过 / exit 0，HEAD `e9e0130584`。本次改动只在既有域内模块（task-codec / compact-answer / refusal-repair / analyzer）里替换判据，**不新增模块、不新增跨包 import 方向**，故承接这个读数：包依赖结构轴相对 develop 无增量、无环。）
- 域内分层读数：`node --test packages/quay/test/domain-history-layering.test.mjs` → tests 8 / pass 8 / fail 0（本轮重取；arm 2 断言 L2 相邻层序成立且 L3 无文件环）。
- 域内全局读数：`bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` → exit 0，tests 289 / pass 289 / fail 0（本轮重取，duration_ms 353611）。
- 边界由解码器算得的实测形态（AC5 的取假对象）：新臂打印 `BOUNDARY-IS-COMPUTED ev:trunc-beta:Plan#0 {"shownChars":600,"sectionChars":1682}` —— 600 与 1682 都是冻结夹具长度算出来的，不是模型声明的；把 `task-codec.ts` 的「未声明 ⇒ 接受并标注」改回「未声明 ⇒ 拒」时该臂转红（上一轮实测 EXIT=1、2 红），恢复后回到 5/5。
- ⛔ 仍未取的外部读数：AC6 的 plantuml-js / wesep-js 付费重跑（需要付费 run 与人的授权），本轮**未**勾选该项，留作（待外部）。
