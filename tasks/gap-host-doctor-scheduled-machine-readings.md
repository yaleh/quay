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

- [x] 一次真实定时运行留下 `{ts, exit, hosts[], classification}` 记录；exit 3 的记录 `classification` 必须是 `not-evaluated` 且 reason 非空，不得是 `healthy`/`finding`。
- [x] 负臂可复现：`HOME=<empty>` 或缺宿主 CLI 时，三个宿主分别 `not-evaluated`、总 exit 3、**不产生 finding**；恢复真实 `HOME` 后读数回到 exit 0。
- [x] `grep -rn 'host-doctor' plugin/scripts/runner-static-gate.ts scripts/test.sh .github/` 仍为 0 命中；本任务没有把机器侧检查塞进 suite/fan-in。
- [x] `node --test plugin/test/host-readiness-probe.test.mjs` 覆盖 healthy / finding / not-evaluated 三臂并全绿。
- [x] 若新增脚本：`bash plugin/scripts/capability-catalog.sh --summary` 显示 0 unclassified，且 shipped-set baseline 的 bump 已提交。
- [x] 未新增 agy/Codex 的 worker/driver 执行面；agy/Codex 仍只通过 MCP 做任务管理，Claude Code 仍是唯一执行宿主。

## DoD

本机 routine 真的跑过一次并把记录写进 `.quay/host-doctor-round.jsonl`；同一命令在缺 CLI 的合成 HOME 下给出 `not-evaluated`（不是 pass、不是 finding）；测试与 catalog 检查绿。仅有一个永远绿的文件断言不算完成。

## Touches

- tasks/gap-host-doctor-scheduled-machine-readings.md
- plugin/scripts/host-readiness-probe.ts
- plugin/test/host-readiness-probe.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- plugin/shipped-set-baseline.json
- plugin/scripts/quality-gate-driver.ts
- plugin/scripts/host-doctor.ts
- plugin/test/host-doctor.test.mjs
- docs/carrier-registry.json
- .gitignore

## Dark axis (ADR-007)

- L_D archguard: package-cycles=0, maxScc=1, packages=30, entities=1241, relations=3855, bridges=0, evaluated=true（`archguard_detect_cycles outputScope=package queryFormat=edge-list`，scope `954cb701` "packages (typescript)"，fresh @ 3a390ffded49；同轮 `import-graph-check.ts . --json` 另得 edges=1940, valueSccs=0, typeSccs=0, evaluated=true）。本任务不改 `packages/` 的 import 边——新增的只有 plugin/scripts 的一个只读探针与其测试、host-doctor 的一个 not-evaluated 分支、quality driver 例程表的一行装配。
- L_G archguard: plugin-scripts-class-cycles=0（scope `08278eb2` "scripts (typescript)", 5147 entities, evaluated=true）, packages-package-cycles=0, maxScc=1；未新增 package 边界、未新增目录级环。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：该标签要求一个能背书的 owning goal AC；当前没有覆盖宿主读数的活动 goal。若 owner 决定升级为 delivery-critical，先立案/指向一个活动 goal AC，再改标签。

## Evidence（2026-12-10 worker round，worktree `gap-host-doctor-scheduled-machine-readings`）

**AC1 — routine 真跑过一次（production 入口 `hostReadinessRoutineFromConfig(root).routine.run()`，非手搓）**：
`FACT state=verified outcome=ran-empty`，写入 `.quay/host-doctor-round.jsonl` 一行：
`{"ts":"2026-12-10T03:32:45.214Z","exit":0,"classification":"healthy","reason":null,"hosts":[{"host":"claude","verdict":"compatible",…},{"host":"codex","verdict":"compatible",…},{"host":"agy","verdict":"compatible",…}],"durationMs":721,"home":"/home/yale","workspace":"<worktree>","doctor":"<worktree>/plugin/scripts/host-doctor.ts"}`
同轮 `.quay/routine-last-run.json` 写入 `{"host-readiness": 1796873565936}`（持久窗口 ⇒ 第二轮 `state=not-evaluated | not due: ran 0m ago within the 1440m interval`）。
exit 3 记录（/tmp/hr-ac2）：`{"exit":3,"classification":"not-evaluated","reason":"not evaluated — claude(claude.userScopeInstall,…); codex(…); agy(…); exit 3 means a reading was not taken …","hosts":[claude=not-evaluated,codex=not-evaluated,agy=not-evaluated]}` ⇒ reason 非空、非 healthy、非 finding。

**AC2 — 负臂（同一 worktree workspace，只改 HOME/PATH 一个变量）**：
· 负臂（HOME=`/tmp/hr-home2` 空目录 + PATH=`/tmp/hr-bin2`（无 codex/agy/claude））：`exit=3, classification=not-evaluated, hosts=[claude=not-evaluated, codex=not-evaluated, agy=not-evaluated]`，probe 自身 exit 0（记录已写）。
· 恢复臂（真实 HOME，同 workspace，同命令）：`exit=0, classification=healthy, hosts=[claude=compatible, codex=compatible, agy=compatible]`。
· 为此修掉一处真实缺陷：`host-doctor` 的 `agy.skillsAvailable` 把「无安装包」读成 failed（用 dev-switch 的 `.agents/skills` 去对 12 个声明 skill），使「缺 CLI 的机器」结构上永远到不了 exit 3 ⇒ 改为无安装包即 not-evaluated（硬规则 3b；Claude/Codex 的兄弟检查本来就是这样）。新臂见 `plugin/test/host-doctor.test.mjs`「NO installed agy package ⇒ skillsAvailable is not-evaluated」。

**AC3**：`grep -rn 'host-doctor' plugin/scripts/runner-static-gate.ts scripts/test.sh .github/` ⇒ 0 命中（grep exit 1）。

**AC4**：`node --test plugin/test/host-readiness-probe.test.mjs` ⇒ 22 tests / 22 pass / 0 fail（healthy、finding、not-evaluated 三臂 + 自相矛盾报告 refused + 配置/例程/窗口/wiring 臂）。

**AC5**：`bash plugin/scripts/capability-catalog.sh --summary` ⇒ `capability-catalog: 440 scripts | 440 declared | 0 unclassified | 433 ship`（新增前 439/439/1 unclassified/432）。`plugin/shipped-set-baseline.json` 追加 source-side increment 条目：files 341→342、bytes 81101588→81133910（+32322 = 该脚本源树字节数），forbidden 三轴保持 0/0/0。

**AC6**：`git diff` 中无任何 agy/codex 的 spawn/exec 新增（`git diff | grep -E '^\+.*(spawn|exec)\w*\(.*(agy|codex)'` ⇒ none）；`quality-gate-driver.ts` 的改动只有例程表装配与启动日志；worker/promotion driver 与 DRIVER_KINDS 未改。

**激活方式（诚实边界）**：`.quay/config.yml` 是 gitignored 运行时状态，`loop.host_readiness:` 段在 worktree 中已注册（`{enabled: true, interval: interval:1440m}`，装配日志 `host-readiness 例程已装配（enabled，interval 1440m）`）。生产主检出需由操作者把同段加入 `.quay/config.yml` 后 quality driver 才会调度它——刻意不做 default-on：该例程读 `$HOME`、spawn 宿主 CLI，default-on 会让每个 driver round（以及每条 `--once` 测试）依赖宿主机器状态。