---
id: gap-ac932-codex-config-toml-closed-set-regression
title: AC-932 二次回归：.codex/config.toml 被 2026-12-07 user-space 决策移出
  CLOSED_SET_ITEMS ⇒ 长期判据恒红；调和为「声明在场 + 不重复 server 定义」
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-932
---
## Proposal

**本轮两次独立测量的同一读数（立案前复跑，cwd=主检出，不是账本尾巴）：**

```
$ bash -c '<AC-932 criterion 逐字>'
FAIL: CLOSED_SET_ITEMS lacks .codex/config.toml
exit=1
```

第二次是 goal-driver 的 `evidence.at=2026-12-14T02:39:21.884Z, verdict=fail`（首次证据 2026-10-30 为 pass）。⇒ 长期判据 AC-932 从 achieved 回退，且两次测量相互独立。

**为什么上一次修复没有站住（机制，不是症状）：**

- `bb1be9f18`（2026-10-30，任务 `gap-quay-init-codex-host-trio-laydown`，已 done，`goal_ac: AC-932`）把三件套写进 `CLOSED_SET_ITEMS`，AC 因此 achieved。
- `40fe5dc4b`（2026-12-07，任务 `gap-quay-init-host-surface-user-space`，已 done）按「user-space MCP」决策把 `.codex/config.toml` **从封闭集移除**，并把守卫翻成相反断言：`packages/quay/test/init.test.mjs:695-703` 断言 `!CLOSED_SET_ITEMS.includes(".codex/config.toml")`；`plugin/test/quay-init.test.mjs:95,144` 断言 init 必须不落该文件；`plugin/skills/init/SKILL.md:79-101` 写「nine-item closed set / No project-scoped .codex/config.toml」；`plugin/scripts/quay-init-closure-assertion.ts:50-61,166-168` 同向；`plugin/scripts/host-doctor.ts:413,430,458` 与 `plugin/test/host-doctor.test.mjs:371,378` 同向。
- **AC-932 从未随之修订**（其 origin 是人 2026-10-30 的显式裁定，执行者不得单方面放宽该定义）⇒ 判据继续要求三件套声明，而代码按新决策反向运行。这不是 AC-349/AC-350 那类「合法重构迁走了承载者、判据路径 stale」；这是**判据与后续设计决策的实质冲突**，所以必须调和，不能只改路径、也不能删守卫变绿。

**可调和之处（本轮实测的接口事实）：** 2026-12-07 反对的是**第二个会漂移的 server 定义**（"a stale cache path, or a relative path that does not resolve"，`packages/quay/src/init/delivery-surface.ts:220-225`），不是「项目里存在 `.codex/config.toml`」本身。`plugin/hosts.json:144-145` 已声明允许的形状：`"projectConfig": ".codex/config.toml"`、`"projectAllowedKeys": ["cwd", "default_tools_approval_mode"]` —— 即**不重声明 `command`/`args`**。因此「声明在场 + 检测优先落盘」可以同时满足 AC 的意图（三件套真的落盘、`cwd` 项目相对）与新决策的约束（不产生第二份漂移定义）：用户级已提供 quay MCP 时不写项目文件（保留今天的行为）；用户级缺位时写出只含允许键、`cwd` 从 init 目标根可解析的文件。

**回退条款（⛔ 不得用删守卫的方式变绿）：** 实现者若证明任何项目级落盘都会重新引入漂移缺陷，**不得**删除相反断言/守卫来让 grep 变绿，也**不得**只加一个不含语义的字符串常量来骗过判据（letter 与 expect 必须同向）；应把任务停在 `needs-human`，正文写明两条裁定冲突与可复现读数，并请求人用 `goal_write` 修订 AC-932 —— 只有人能放宽它。

## Plan

1. **源声明**：`packages/quay/src/init/delivery-surface.ts` —— 把 `.codex/config.toml` 加回 `CLOSED_SET_ITEMS`，并把 2026-12-07 注释改写为调和后的策略（何时写 / 何时不写、只允许 `projectAllowedKeys`、检测优先）。
2. **落盘行为**：`packages/quay/src/init.ts` —— 实现条件落盘（用户级 quay MCP 已存在 ⇒ 不写；缺位 ⇒ 写最小项目配置，`cwd` 从 init 目标根解析且不得硬编码宿主路径）；同步 `plugin/.codex/AGENTS.md` 模板正文（`AGENTS.md` 是 byte-identical 单一来源）与既有「no project config」注释。语义以 `plugin/scripts/codex-stage1-selfcheck.sh` / `codex-stage1-spawn-verify.sh` 的实测为准，不靠假定。
3. **守卫翻转（同一载体逐处）**：`packages/quay/test/init.test.mjs:695-719`（相反断言 → 两臂行为测试）、`plugin/test/quay-init.test.mjs:95,144`、`packages/quay/test/init-rerun-convergence.test.mjs:157`（SKILL.md 写面必须等于 `CLOSED_SET_ITEMS`）、`plugin/scripts/quay-init-closure-assertion.ts`（`CLOSED_SET_FILES` / `CLOSED_SET_ALL` / 报告条数）、`plugin/skills/init/SKILL.md`（写面表 + 说明）、`plugin/scripts/host-doctor.ts` 的 `codex.consumerProjectMcp` 语义与 `plugin/test/host-doctor.test.mjs`；策略文本若变则同步 `plugin/hosts.json`。按硬规则 5b 在同一载体 grep 该原则的其它适用点，命中数与前 3 条贴进提交。
4. **两臂 + 负控制（临时 HOME / 临时工作区）**：臂 A 用户级 quay MCP 在 ⇒ `quay init` 不写 `.codex/config.toml`、`host-doctor` 的 `codex.consumerProjectMcp` passed；臂 B 用户级缺位 ⇒ 写出只含允许键且 `cwd` 项目相对可解析的文件，同时 `.agents/skills/` 为目录、`AGENTS.md` 为文件。负控制：把 `delivery-surface.ts` 复制到 scratch 目录并删掉该字面，用同一判据对副本运行 ⇒ exit≠0 且 stderr 带成因。
5. **收尾**：全仓（`packages/` + `plugin/`）grep 其余「必须不落」的相反断言；`docs/proposals/*` 属历史提案不追改，但把读数与取舍记录进任务正文。

## AC

- [ ] AC-932 criterion 逐字复跑 exit 0（三条 grep），贴 exit 码与 stderr（应为空）：命令从 `goals/AC-932-*.md` 的 `criterion:` 块逐字取，⛔ 不在测试里重写一份判据。
- [ ] 负控制可判红（证明判据不是恒真）：把 `delivery-surface.ts` 复制到 scratch 目录并删掉 `".codex/config.toml"` 字面，用同一判据对该副本运行 ⇒ exit≠0 且 stderr 含 `FAIL: CLOSED_SET_ITEMS lacks .codex/config.toml`；贴两条命令与读数。
- [ ] 单源守卫绿：`node --experimental-strip-types plugin/scripts/quay-init-closure-assertion.ts` exit 0，且其输出中封闭集条目包含 `.codex/config.toml`（贴该行原文）。
- [ ] 两臂行为测试绿：`node --test --test-name-pattern AC-932 packages/quay/test/init.test.mjs` 运行 ≥2 个测试且 exit 0 —— 臂 A（用户级 quay MCP 在）init 后 `<root>/.codex/config.toml` 不存在且 `codex.consumerProjectMcp` passed；臂 B（用户级缺位）文件存在、只含 `projectAllowedKeys` 且 `cwd` 从项目根可解析；两臂 `.agents/skills/` 为目录、`AGENTS.md` 为文件。
- [ ] 相邻守卫同步绿：`node --test packages/quay/test/init-rerun-convergence.test.mjs plugin/test/quay-init.test.mjs plugin/test/host-doctor.test.mjs` exit 0，且 `grep -rn '!CLOSED_SET_ITEMS.includes(".codex/config.toml")' packages/ plugin/ | wc -l` = 0（任务体自身不在该 scope）。
- [ ] 范围门绿：`bash scripts/test.sh --for-task gap-ac932-codex-config-toml-closed-set-regression --allow-thin` exit 0；全量 suite 留给 fan-in 机械阶段。

## DoD

真实落地（DIR-026 Reading A）：AC-932 的判据在**落 develop 后**仍可复现为 exit 0，且不是靠删守卫或无语义字符串常量变绿 —— `quay init` 在一个全新临时项目上**实际落出**三件套（贴 `find` / `ls` 读数与生成文件内容），用户级已提供 MCP 的机器上**实际不写**项目文件（贴同一读数），`host-doctor` 对两种现场给出与策略一致的判定；仓库 `packages/` + `plugin/` 内不存在仍声称「必须不落 `.codex/config.toml`」而与被恢复声明冲突的守卫/文档（grep 计数 0，豁免项清单入正文）。若实现者行使回退条款，则 DoD 改为：任务停在 `needs-human`，两条裁定冲突与可复现读数成文，且未改动任何守卫。

## Touches

- packages/quay/src/init/delivery-surface.ts
- packages/quay/src/init.ts
- packages/quay/test/init.test.mjs
- packages/quay/test/init-rerun-convergence.test.mjs
- plugin/skills/init/SKILL.md
- plugin/scripts/quay-init-closure-assertion.ts
- plugin/scripts/host-doctor.ts
- plugin/test/host-doctor.test.mjs
- plugin/test/quay-init.test.mjs
- plugin/hosts.json
- plugin/.codex/AGENTS.md
- tasks/gap-ac932-codex-config-toml-closed-set-regression.md
