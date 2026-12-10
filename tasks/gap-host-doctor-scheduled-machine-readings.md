---
id: gap-host-doctor-scheduled-machine-readings
title: host-doctor 的机器侧读数纳入定时 routine（not-evaluated 不立案）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-doctor-agy-version-parity
---
## Proposal

宿主支持现在有两层读数：仓库侧 `host-parity-check` 每轮 static gate 跑（`plugin/scripts/runner-static-gate.ts:1126`，`@static-tier always`），机器侧 `host-doctor` 只有人手动跑。实测 2026-12-10：`grep -rn 'host-doctor' .github/ scripts/test.sh plugin/scripts/runner-static-gate.ts` 为 0 命中；同一天 `agy plugin list --json` 报已安装插件 `0.34.0`，而本检出 `plugin/VERSION` 是 `0.35.0-dev`——这类安装漂移不会自动出现在任何一轮里。

本任务把机器侧读数接进定时 routine：每次运行 `host-doctor --json` 并把 `{ts, exit, hosts[]}` 落成记录；exit 0 = healthy，exit 1 = 真实不一致（可立案），exit 3 = `not-evaluated`（缺 CLI/未认证/记录不可读，只记录、不立案、不伪装成健康）。⛔ 不把 `host-doctor` 加进 `runner-static-gate.ts`、`scripts/test.sh` 或 fan-in：它读 `$HOME`、spawn 宿主 CLI，非 hermetic。

**人裁定约束（2026-12-10，逐字执行）**：drivers 仅使用 Claude Code 执行任务；agy / codex 只调用 MCP 进行任务管理。本任务不得新增 agy/Codex 的 worker/driver 执行面，也不得改变三宿主现有角色。

**交付关键性说明**：本任务不带 `delivery-critical` 标签、不写 `goal_ac`。该标签的前提是存在能背书的 owning goal AC；当前 goals/ 中没有覆盖宿主读数的活动 goal（`grep -rli agy goals/` = 0）。不伪造 `goal_ac` 指向 achieved/retired AC。

## Plan

1. 先读 routine track 的正本（`plugin/scripts/probe-routine.ts` 与 `.quay/config.yml` 的 `loop.routines:` 消费点），确认探针的输入/输出形态；若现有 routine 能直接跑该命令，优先不加新脚本。
2. 若需要包装，新增 `plugin/scripts/host-readiness-probe.ts`：运行 `host-doctor --json`，把 `{ts, exit, hosts, classification}` 追加到 `.quay/host-doctor-round.jsonl`；`classification` 三值 = `healthy` / `finding` / `not-evaluated`。
3. exit 3 必须保留为 `not-evaluated`，带非空 reason；不得写成 finding，也不得写成 pass。
4. 在 routine 配置注册日/周节奏；配置本身是运行时状态（`.quay/config.yml` 是 gitignored），不作为 Touches 的 tracked 文件。
5. 新增 `plugin/test/host-readiness-probe.test.mjs`：正臂（合成 doctor JSON ⇒ healthy）、finding 臂（exit 1 ⇒ finding）、not-evaluated 臂（`HOME` 空目录或缺 CLI ⇒ exit 3 + 非空 reason，且不产生 finding）。
6. 若新增脚本，按规则登记 capability catalog 与 committed shipped-set baseline。
7. 不修改 `runner-static-gate.ts` / `scripts/test.sh` / `.github/` 的判定面。

## AC

- [ ] 一次真实定时运行留下 `{ts, exit, hosts[], classification}` 记录；exit 3 的记录 `classification` 必须是 `not-evaluated` 且 reason 非空，不得是 `healthy`/`finding`。
- [ ] 负臂可复现：`HOME=<empty>` 或缺宿主 CLI 时，三个宿主分别 `not-evaluated`、总 exit 3、**不产生 finding**；恢复真实 `HOME` 后读数回到 exit 0。
- [ ] `grep -rn 'host-doctor' plugin/scripts/runner-static-gate.ts scripts/test.sh .github/` 仍为 0 命中；本任务没有把机器侧检查塞进 suite/fan-in。
- [ ] `node --test plugin/test/host-readiness-probe.test.mjs` 覆盖 healthy / finding / not-evaluated 三臂并全绿。
- [ ] 若新增脚本：`bash plugin/scripts/capability-catalog.sh --summary` 显示 0 unclassified，且 shipped-set baseline 的 bump 已提交。
- [ ] 未新增 agy/Codex 的 worker/driver 执行面；agy/Codex 仍只通过 MCP 做任务管理，Claude Code 仍是唯一执行宿主。

## DoD

本机 routine 真的跑过一次并把记录写进 `.quay/host-doctor-round.jsonl`；同一命令在缺 CLI 的合成 HOME 下给出 `not-evaluated`（不是 pass、不是 finding）；测试与 catalog 检查绿。仅有一个永远绿的文件断言不算完成。

## Touches

- tasks/gap-host-doctor-scheduled-machine-readings.md
- plugin/scripts/host-readiness-probe.ts
- plugin/test/host-readiness-probe.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- plugin/shipped-set-baseline.json

## Dark axis (ADR-007)

- L_D: 本任务只新增一个只读探针与其测试，不改 `packages/` 模块依赖边；import-graph 读数在实施轮取。
- L_G: 不新增 package 边界或模块循环；archguard 读数在实施轮取。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：该标签要求一个能背书的 owning goal AC；当前没有覆盖宿主读数的活动 goal。若 owner 决定升级为 delivery-critical，先立案/指向一个活动 goal AC，再改标签。