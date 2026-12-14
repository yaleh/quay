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

- [x] AC-932 criterion 逐字复跑 exit 0（三条 grep），贴 exit 码与 stderr（应为空）：命令从 `goals/AC-932-*.md` 的 `criterion:` 块逐字取，⛔ 不在测试里重写一份判据。⇒ cwd=任务 worktree，逐字复跑 **exit=0**，stderr 为空。基线对照（本轮实跑）：把 **develop 树**的 `delivery-surface.ts` checkout 到 scratch（副本 sha256=`0bf6721081007e231bfb7ef0a1293045af7b340ae1febfc825805abe647db7fc`），同一判据对副本运行 ⇒ **exit=1**，stderr=`FAIL: CLOSED_SET_ITEMS lacks .codex/config.toml`。
- [x] 负控制可判红（证明判据不是恒真）：把 `delivery-surface.ts` 复制到 scratch 目录并删掉 `".codex/config.toml"` 字面，用同一判据对该副本运行 ⇒ exit≠0 且 stderr 含 `FAIL: CLOSED_SET_ITEMS lacks .codex/config.toml`；贴两条命令与读数。⇒ `mktemp -d /tmp/ac932-negctl-XXXXXX`，`grep -v '"\.codex/config\.toml"'` 生成副本（diff 删除 **1** 行），同一判据对副本运行 ⇒ **exit=1**，stderr=`FAIL: CLOSED_SET_ITEMS lacks .codex/config.toml`。
- [x] 单源守卫绿：`node --experimental-strip-types plugin/scripts/quay-init-closure-assertion.ts` exit 0，且其输出中封闭集条目包含 `.codex/config.toml`（贴该行原文）。⇒ **exit=0**；该行原文：`  closed-set items (10): .quay/config.yml, .quay/profiles.yml, tasks, goals, .gitignore, .claude/launch.settings.json, .claude/settings.json, .codex/config.toml, .agents/skills, AGENTS.md`（随后 `PASS: … the failure path reports all 10 closed-set items`）。注：该脚本此前必须显式 `--gate`，现默认即 gate 模式（`--gate` 仍接受），否则任务给的字面命令只会 exit 2。
- [x] 两臂行为测试绿：`node --test --test-name-pattern AC-932 packages/quay/test/init.test.mjs` 运行 ≥2 个测试且 exit 0 —— 臂 A（用户级 quay MCP 在）init 后 `<root>/.codex/config.toml` 不存在且 `codex.consumerProjectMcp` passed；臂 B（用户级缺位）文件存在、只含 `projectAllowedKeys` 且 `cwd` 从项目根可解析；两臂 `.agents/skills/` 为目录、`AGENTS.md` 为文件。⇒ `tests 2 / pass 2 / fail 0`，exit=0：`✔ AC-932 arm A … (419ms)`、`✔ AC-932 arm B … (408ms)`。两臂都用 fixture `HOME` + `CODEX_HOME` 钉住，机器环境不能决定哪一臂跑；臂 B 的允许键集从 `plugin/hosts.json` 的 `mcp.projectAllowedKeys` 读取（新增键未声明即红）。
- [x] 相邻守卫同步绿：`node --test packages/quay/test/init-rerun-convergence.test.mjs plugin/test/quay-init.test.mjs plugin/test/host-doctor.test.mjs` exit 0，且 `grep -rn '!CLOSED_SET_ITEMS.includes(".codex/config.toml")' packages/ plugin/ | wc -l` = 0（任务体自身不在该 scope）。⇒ `tests 51 / pass 51 / fail 0`，exit=0；grep 计数 **0**。另按硬规则 5b 在同一载体扫其它相反表述：`grep -rn 'must not write a project-scoped .codex|NOT .codex/config.toml|No project-scoped' packages/ plugin/` 命中数 **0**（前 3 条：无）——命中全部随本次翻转消失，无残留整句。
- [x] 范围门绿：`bash scripts/test.sh --for-task gap-ac932-codex-config-toml-closed-set-regression --allow-thin` exit 0；全量 suite 留给 fan-in 机械阶段。⇒ 在 **merge develop 之后**的 worktree 上跑，**exit=0**，`tests 227 / pass 227 / fail 0`，`tmp-root … leaked=0`；scoped-gate 缓存按 develop `c2345af5` 写入（即最后一次 merge 后实跑的同一棵树）。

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

## 验证记录（2026-12-14，worker 会话实测）

**两臂真实落盘（不是 fixture 读数：都是 `quay init` 真跑出来的树）**

- 臂 B（临时 `HOME`/`CODEX_HOME` 里**没有**用户级 quay MCP）：`init exit=0`；`find . -type f` =
  `./AGENTS.md ./claude/launch.settings.json ./claude/settings.json ./.codex/config.toml ./.gitignore ./.quay/config.yml ./.quay/profiles.yml ./scripts/test.sh`；
  `.agents/skills` 为目录、`AGENTS.md` 为文件。生成文件正文：
  `[mcp_servers.quay]` + `cwd = "."`（全文只有这两个赋值以外的注释，**无 `command`/`args`**，无
  `default_tools_approval_mode`）。
- 臂 A（临时 `HOME` 的 `~/.codex/config.toml` 声明 `[plugins."quay@quay-local"] enabled = true`）：
  `init exit=0`；`find` 输出**没有** `./.codex`（`ls .codex` ⇒ No such file or directory），其余
  `.agents/skills/`、`AGENTS.md`、`tasks/`、`goals/` 照常落出。
- `host-doctor`（同一个 `--workspace`/`--home`）：
  臂 A ⇒ `codex.consumerProjectMcp: passed`（`no .codex/config.toml — the consumer re-declares no server`）；
  臂 B ⇒ `codex.consumerProjectMcp: passed`（`carries only the allowed keys … no server re-declaration`）、
  `codex.workspaceCwd: passed`（`cwd=. resolves to <proj>`）、`codex.workspaceApproval: passed`（该键缺席）。

**取值不是恒真（两个方向都判过）**

- 正向：判据 exit 0（上文 AC1），closure assertion exit 0 且打印十项闭集（AC3）。
- 反向：删掉那个字面后同一判据 exit 1 并带成因（AC2）；closure assertion 在**未重建 vendored bundle**
  时先报过 `failure-report-missing: .codex/config.toml`（exit 1）——即它真的按新成员判，不是恒绿；
  重建 `packages/quay/{,native/}dist` + `sync-vendor --sync-dist` 后才转绿。
- 守卫方向：`!CLOSED_SET_ITEMS.includes(".codex/config.toml")` 与「必须不落」文案的 grep 计数均为 0，
  且被替换成**行为断言**（两臂 + 允许键子集 + 不得 `command`/`args`），不是只删不补。

**豁免项清单**：无 —— `packages/` + `plugin/` 内 grep 计数为 0，没有需要保留的「必须不落」表述。

**ADR-007 结构轴**：L_D archguard: entitySccCount=0 directoryCycleCount=0 scopes=6 exit=0
（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root <worktree>`，六个 scope 全
`evaluated=true`；本轮只在既有 phase 模块 `delivery-surface.ts` 内新增两个导出函数并改写 `init.ts` 的一个
写入助手，未新增模块边，结构与基线一致）。L_G（god-package / 重复抽象）本轮**未测**：按硬规则 4 推论一
不设数值阈值，故不在此充当读数。

## Blocker

**2026-12-14T03:19:39.636Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
