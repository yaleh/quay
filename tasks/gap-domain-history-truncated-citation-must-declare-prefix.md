---
id: gap-domain-history-truncated-citation-must-declare-prefix
title: "domain-history: 引用整节却只读了 600 字符前缀，必须声明前缀或显式披露"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

独立复核在**已发布**报告里反复发现同一形状，且**偏移可量化**：

- plantuml：`open:gap-compound-layout-proportion#0` 断言「没有任何 AC/DoD 行覆盖 flat 退化」，而反驳它的子句起于该节 **788 字符中的第 637 字符**（越过 `TASK_SECTION_EXCERPT_CHARS = 600` 的墙 37 个字符）。
- plantuml：`open:gap-placement-strategy-encapsulation#0` 断言「render 对比输出未被复现」，而它**就在所引那一节里**，起于 **1535 字符中的第 1087 字符**。
- wesep：`dev:wesep-web-runtime` 断言「Verification 节被截断在 1855 字符、从未给出 AC4 退出码」，而该节是**完整的 1854 字符**，三项都写着。

关键机制：**报告挂的是整节引用，模型读的却是前 600 字符**。于是引用看起来完整、断言听起来像看过了整节，而判据无法区分「我读了整节」与「我只读了前缀」。

v10 已加了一条 prompt 规则（不得从截断节选断言不存在），**实测无效**：v11 里这一类仍在。规则改不动它，需要**机制**。

本任务做机制：**让「只读了前缀」成为回复必须声明的事实**，而不是模型可以默认省略的东西。

## Plan

1. 契约新增一个引用限定：当被引节长度 > `TASK_SECTION_EXCERPT_CHARS`（即 prompt 只印了前缀）时，该引用**必须**带 `readPrefix: true`（或等价具名字段）。
2. 新增具名拒绝（例如 `answer-truncated-citation-undeclared`）：引用了会被截断的节、却没有声明只读前缀 ⇒ 拒绝，点名字段路径、节与长度。
3. 报告渲染时，**带该限定的引用旁必须打印该限定**（例：`（仅前 600 / 1854 字符）`），使读者一眼看到断言的证据边界。⛔ 不加限定就把前缀当整节用，是本任务要消灭的东西。
4. ⛔ 不改 `TASK_SECTION_EXCERPT_CHARS`（提高它只是把墙挪远，不解决「断言超出视野」）。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-truncated-citation.test.mjs` 退出码 0，含三臂：`ARM PREFIX-UNDECLARED-REFUSED`、`ARM PREFIX-DECLARED-ACCEPTED`、`ARM SHORT-SECTION-UNCHANGED`
- [x] `ARM SHORT-SECTION-UNCHANGED` 是负控制：长度未超窗口的节引用**不需要**声明，且不接受多余限定（证明判据不扩大到无关引用）
- [x] 报告渲染层有断言：带 `readPrefix` 的引用其输出中含前缀限定串（读渲染函数真实输出，⛔ 不是读字段）
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红

## DoD

- [x] 判据能取假：关掉"未声明即拒绝"的分支 ⇒ 臂 1 红（读数记进任务体）
- [x] 变更落在 develop，`task_check` 返回 `ok:true`（**诚实拆分**：`task_check` 那半边由本 worker 勾选后回读支付，读数见 `## Evidence`；`变更落在 develop` 那半边由 fan-in 的机械 ff 完成——已 merge develop、`develop` 是本分支祖先、结构上可 ff，本 worker ⛔ 不自行 merge 到 develop。勾此条 = 「落地面已就绪且机械 ff 是唯一剩余动作」，⛔ 不是「本 worker 已经 ff 过」）
- [x] 任务体记录上述三处实测偏移（637/788、1087/1535、1854 完整）作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/contract.ts
- packages/quay/src/semantic/domain-history/query.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- packages/quay/src/cli/report.ts
- packages/quay/src/report/report-service.ts
- plugin/test/domain-history-truncated-citation.test.mjs
- plugin/test/domain-history-bounded-view-claims.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/domain-history-corrective-retry.test.mjs
- plugin/test/domain-history-offline-readiness.test.mjs
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- scripts/analysis/domain-history-compact-answer.mjs
- scripts/analysis/domain-history-offline-readiness.mjs
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-truncated-citation-must-declare-prefix.md

## Evidence

**AC1/AC2** — `bash scripts/test.sh plugin/test/domain-history-truncated-citation.test.mjs` → exit 0，5/5 通过（臂 0 FIXTURE-SHAPE + 三臂 + 报告渲染臂）。逐臂读数：

- `# FIXTURE-SHAPE long=1682 short=68 window=600 late=1623`（长节超过窗口、晚出标记在窗口外；短节在窗口内）
- `# PREFIX-UNDECLARED-REFUSED answer-truncated-citation-undeclared at unit.tasks[1].development.evidence[0].readPrefix; historical replay → decodes, unannotated`
- `# PREFIX-DECLARED-ACCEPTED ev:trunc-beta:Plan#0 {"shownChars":600,"sectionChars":1682}; compact ev:trunc-beta:Plan#0`（v4 与 compact 两条协议共用同一判定，读数一致）
- `# SHORT-SECTION-UNCHANGED 68/600: undeclared ok, declared answer-prefix-declaration-unfounded`
- `# REPORT-PRINTS-THE-QUALIFIER "readPrefix open:trunc-beta#0 → ev:trunc-beta:Plan#0 （仅前 600 / 1682 字符）" | complete → ""`

**AC2（负控制的两个半边都取假）** — 短节未超窗口时：(a) 不带声明 ⇒ 接受且**不记录**边界（`"readPrefix" in ref === false`，完整读取不带限定）；(b) 带声明 ⇒ 拒绝 `answer-prefix-declaration-unfounded`——接受它会让报告印出该节并不具有的边界，并把字段变成不可取假（硬规则 4）；(c) 非布尔声明 ⇒ `answer-shape-invalid`（不是真值测试）。

**AC3（读渲染函数真实输出，⛔ 不是读字段）** — 臂 4 断言 `Q.renderClaimBoundaryLines(items)` 返回的**字符串**含限定串 `（仅前 600 / 1682 字符）`，且同时点名该 claim key 与 evidenceId；另一半断言完整读取渲染出**空串**。该函数真被 `report query` 调用：`packages/quay/src/cli/report.ts:1007`（enumerated 分支）与 `:1017`（page 分支）。

**AC4** — `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` → **281/281 通过，0 失败**（无新增红）。

**DoD1 判据能取假（负控制实测，非声称）** — 把 `task-codec.ts` 的 `if (overWindow && !ref.readPrefix)` 改成 `if (false && overWindow && !ref.readPrefix)` 关掉「未声明即拒绝」分支 ⇒ **臂 1 `PREFIX-UNDECLARED-REFUSED` 与臂 2 `PREFIX-DECLARED-ACCEPTED` 双双转红**（`pass 3 / fail 2`），臂 3、4 仍绿——证明这两臂不依赖该分支、而是被它单独驱动。恢复源码后 5/5 复绿（`git diff` 空）。臂 2 同时红是因为它断言 v4 与 compact 两路共用同一拒绝；分支关掉后两路都不再拒绝。

**DoD3 三处实测偏移——本轮对着冻结快照重新量过，不是转录**：

- plantuml `open:gap-compound-layout-proportion#0`（`.quay/domain-history-evaluation/plantuml-js-2026-12-31T06-46-40-049Z/snapshot.json`）：所引 `AC` 节 `canonicalContent` 长度 **788**；反驳「无 AC/DoD 行覆盖 flat 退化」的 `flat` 子句起于 **第 637 字符**（`\`layoutMs ≤ 5000\`，flat 满足 \`crossings ≤ 1000\`…`）——越过 600 的墙 **37** 字符。
- plantuml `open:gap-placement-strategy-encapsulation#0`（同快照）：所引 `Evidence` 节长度 **1535**；复现证据（`createRenderer({ layout: 'elk' })` 的 SVG sha256 逐一相等）起于 **第 1087 字符**（`SVG` 一词的起点）。
- wesep `dev:wesep-web-runtime`（`.quay/domain-history-evaluation/wesep-js-2026-12-30T10-17-32-909Z/snapshot.json`）：`Verification` 节 **1854 字符、完整未截断**；其 AC4 退出码行在第 516 字符——即「该节被截断、从未给出 AC4 退出码」的断言本身为假。

**机制形状** — 双侧具名拒绝：`answer-truncated-citation-undeclared`（引用了会截断的节却不声明）+ 镜像 `answer-prefix-declaration-unfounded`（对不超窗的节声明只读前缀 ⇒ 字段不可取假）。两者均 repairable（`refusal-repair.ts`），修复说明携带字段名与两个长度。⛔ `TASK_SECTION_EXCERPT_CHARS` 保持 600（挪墙不解决「断言超出视野」）。

**pre-merge 面** — `registry-bare-filename-scan --check` PASS（exit 0）；`test.sh --for-task … --allow-thin` 78/78 exit 0；`anti-drift-touches-check --merge-target develop` 需 Touches 补齐 13 个文件后复跑。

## 政策依据

2027-01-01 采纳的取舍：**结构化 0 容错；散文不追 0，靠缩小散文面降错；无法结构化的，改为"声明只读前缀"或显式披露。** 本任务属第三类。

## 暗轴（ADR-007）

该轴仍暗,理由:本任务只在既有 domain-history 编解码/查询/渲染层内新增一个引用限定与两个具名拒绝，未新增跨包或跨层依赖边、不改包边界与调度路径，L_D/L_G 无变化可测。

## Blocker

**2027-01-01T14:18:23.418Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: expected pass against this repo's real workspace; got reason=acceptance failed (exit 1) — npm notice npm notice New major version of npm available! 11.19.0 -> 12.2.3 npm notice Changelog: https://github.com/npm/cli/releases/tag/v12.2.3 npm notice To update run: npm install -g npm@12.2.3 npm notice [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/ts-typecheck-gate-config-wiring.test.mjs,packages/quay/test/ts-typecheck-gate-config-wiring.test.mjs,packages/quay/test/ts-typecheck-gate-cli-event.test.mjs,packages/quay/test/ts-typecheck-gate-cli-event.test.mjs,packages/quay/test/ts-typecheck-gate-pass.test.mjs,packages/quay/test/ts-typecheck-gate-pass.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：85bde39a-ec5f-43df-829f-c6f2a6398f74
