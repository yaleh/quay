---
id: gap-observation-worker-process-name-from-profiles
title: Core live worker 扫描从项目 profiles.yml 解析 task-worker 名而非硬编码 quay-task-worker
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
<!-- dedup-ref --> `gap-reconcile-finalizes-live-worker-as-exited-and-double-dispatches-same-task` 已让插件 worker-driver 的存活探测从项目 `.quay/profiles.yml` 解析 `roles.task-worker.name`，并在其完成记录中点名 Core `packages/quay/src/observation/model.ts` 的 `WORKER_PROCESS_NAME = "quay-task-worker"` 是仍未处理的镜像实例；`gap-no-readonly-surface-for-live-inflight-workers` 已落地 `quay driver live` 只读出口，但它复用同一 Core scanner，因而并未消除该盲区。第三方工作区（已观测 claudecodeui）的 worker 名为 `claudecodeui-task-worker`，实际 cmdline 带 `-n claudecodeui-task-worker` 与正确的 `Task:` / `Repo root:` 标记；Core 先要求 cmdline 包含硬编码 `quay-task-worker`，导致有效 worker 永远进不了解析与 root 过滤，最终 In-flight UI 空白。此任务只修 Core 观测层，不改任何项目 profiles、插件 worker 启动名或 CLI 契约。

## Plan
1. 在 Core observation liveness 路径读取被观察 workspace 的 `.quay/profiles.yml`，解析 `roles.task-worker.name`；缺失、非法或字段缺失时返回具名的不可评估/回退状态，不把读配置失败伪装成 worker 数为零，也不信任 worker 自报的角色来替代配置。
2. 将解析出的 worker name 明确传入 `workerTaskIdFromCmdline`、`workerRepoRootFromCmdline` 与 `readLiveWorkerProcesses`；保留默认 `quay-task-worker` 兼容 quay 自身旧 workspace，避免多份进程扫描或 plugin import。
3. 保留按 `Repo root:` 对 `/proc` 的 host-global 结果做项目隔离；新增使用非默认 `claudecodeui-task-worker` 的双向测试：指定 claudecodeui root 时收录 claudecodeui worker、不收录 quay/其他 root worker；换成另一 root 时结果反向。
4. 更新 `packages/quay/test/observation.test.mjs` 中对 cmdline parser 与 `/proc` scan 的直接单测，覆盖 profiles 缺失/非法回退、空 role 名不误匹配、正确 Task/Repo root 标记与 root 过滤。

## AC
- [x] 使用 profiles fixture `roles.task-worker.name: claudecodeui-task-worker` 和真实形态 cmdline `-n claudecodeui-task-worker ... Task: MU-02. Repo root: /data/home/yale/work/claudecodeui.`，`workerTaskIdFromCmdline` / `workerRepoRootFromCmdline` 读回 `MU-02` 与 claudecodeui root；该输入在改动前必须因 `WORKER_PROCESS_NAME` 硬编码而读为未命中，形成 red-first 对照。
- [x] 对一个含 claudecodeui worker、quay worker、其他项目 worker 的 fake `/proc`，`readLiveWorkerProcesses(procDir,{root:claudecodeuiRoot,workerProcessName:profileName})` 仅返回 claudecodeui worker；将 root 换为 quay root 后只返回 quay worker；不带 `Repo root:` 的旧/foreign cmdline 在 root-scoped 调用中被排除。
- [x] profiles 文件缺失、YAML 非法、`roles.task-worker.name` 缺失/空值各有具名结果；不得把 parse/unreadable failure 与“成功解析后零 worker”共用一个判定值。Quay 自身缺省 profiles 仍可扫描 `quay-task-worker`。
- [x] `node --test packages/quay/test/observation.test.mjs` 与 `node --test packages/quay/test/cli-live.test.mjs` 退出码均为 0；既有测试不删除、不跳过，测试数不减少。
- [x] 在 claudecodeui 有 worker 活跃的真实窗口，使用 `quay driver live --root /data/home/yale/work/claudecodeui --json` 读到对应 taskId；同一时刻 Quay root 输出不包含该 worker。若执行窗口没有真实 worker，明确记录未取到自然生产样本，不以 fixture 冒充。
- [x] `bash scripts/test.sh --for-task gap-observation-worker-process-name-from-profiles --allow-thin` 退出码为 0，且 `anti-drift-touches-check.ts` 报告所有实际变更在 Touches 内；packages/quay 类型检查通过。

## Definition of Done
Core 的所有 live worker cmdline 判定均由目标 workspace 的 task-worker profile 驱动，`quay-task-worker` 仅作为兼容缺省；root 隔离保持 fail-closed。red-first fixture 和两 root 负控通过，既有 `quay driver live` 只读出口在真实 claudecodeui worker 在飞时能读到任务；若当轮没有生产 worker，fixture 只证明实现，不声称生产载体验证已完成。

## Evidence

### AC1 — red-first 对照（同一输入，改动前 / 改动后各跑一次**真实模块**）
探针 `/tmp/ac-obs-probe.mjs` 动态 import 传入树的 `packages/quay/src/observation.ts`，输入为真实形态 cmdline：`-n claudecodeui-task-worker -p … Task: MU-02. Repo root: /data/home/yale/work/claudecodeui. …`

- 改动前（`git stash push -- packages/quay/src/observation/{liveness,model}.ts` 后同一探针）：
  `{"default_taskId":null,"named_taskId":null,"named_repoRoot":null,"has_resolver":false}`
  ⇒ 硬编码门把**同一个**有效 worker cmdline 读成「不是 worker」，连显式传入正确名字也救不回来。
- 改动后：
  `{"default_taskId":null,"named_taskId":"MU-02","named_repoRoot":"/data/home/yale/work/claudecodeui","has_resolver":true,"profiles":{"state":"resolved","name":"claudecodeui-task-worker","fromProfiles":true}}`

单测 `observation.test.mjs` "AC1: a renamed project's worker cmdline is MISSED by the hardcoded name and READ by the profile name"（含同样两条控制断言，且名字来自 fixture 载体而非测试字面量）。

### AC2 — fake `/proc` 三项目 + 无 marker 旧形态
`observation.test.mjs` "AC2: the /proc scan collects ONLY the root-matching project's worker, and flips with the root"：4 个 pid（100 claudecodeui/MU-02、101 quay、102 quay-fleet、103 有名字但无 `Repo root:`）。
- `{root:claudecodeuiRoot, workerProcessName:"claudecodeui-task-worker"}` ⇒ `["MU-02"]`
- `{root:quayRoot, …}` ⇒ `["gap-quay-task"]`；`{root:fleetRoot, …}` ⇒ `["fleet-task"]`
- 103（无 `Repo root:`）在任何 root-scoped 调用中都不出现。
- 生产形态（只传 `{root}`，名字由该 root 的载体解析）⇒ 同样只回 `["MU-02"]`，`processName.state=resolved`、`procState=ok`（证明修复真的到达 `readLive`/serve 走的那个调用形状）。

### AC3 — 每种配置文件失败各有具名取值
`observation.test.mjs` "AC3: every profiles failure mode has its OWN named state…"：8 个 fixture ⇒ `profiles-absent` / `profiles-invalid-yaml` / `profiles-invalid-shape` / `role-missing`（无 roles、无 task-worker 两例）/ `role-name-missing` / `role-name-empty`（空串、纯空白两例）；合集断言为 6 个互不相同的取值。另：无 root ⇒ `no-root`（不与 `profiles-absent` 同值）。
同一断言里的关键区分：坏载体与好载体**worker 数同为 0**，但 `processName.state` 一个是 `profiles-invalid-yaml`、一个是 `resolved` —— 「读不懂」与「确认 0 个」不是同一个值；`/proc` 读不到另有 `procState:"unreadable"`。
`observation.test.mjs` "AC3b: quay's own workspace (no profiles carrier) still scans `quay-task-worker`"：无载体 ⇒ `state=profiles-absent`，仍扫到 `quay-task-worker` 的 worker（back-compat）。

### AC4 — 两个测试文件的退出码与测试数
- `node --test packages/quay/test/observation.test.mjs` ⇒ 67 tests / 67 pass / 0 fail（退出 0）；develop 同文件 `^test(` 计数 63 ⇒ 净增 4，未删未跳。
- `node --test packages/quay/test/cli-live.test.mjs` ⇒ 13 tests / 13 pass / 0 fail（退出 0）；develop 计数 11 ⇒ 净增 2，未删未跳。
（`cli-live` 新增两条走真实 CLI 路径：改名 profiles 的工作区仍 exit 0 且 `workerSignal.evaluated=true`；非法 profiles 不抛异常而是给出合法 JSON。）

### AC5 — 生产载体读数（诚实记录：未取到 claudecodeui 的自然在飞窗口）
- **真实 claudecodeui 载体验证成立**：`resolveWorkerProcessName("/data/home/yale/work/claudecodeui")` ⇒ `state=resolved`、`name=claudecodeui-task-worker`、`fromProfiles=true`（读的是该工作区真实 `.quay/profiles.yml`，不是 fixture）。
- `quay driver live --root /data/home/yale/work/claudecodeui --json`（worktree 代码，2026-12-18T03:41:59Z–03:42:04Z）：exit 0，`workerSignal.evaluated=true`，`inFlight=[]`。
- 同一时刻 `--root /data/home/yale/work/quay` ⇒ `inFlight` 5 条，其中**两个带真实 pid 的活 worker**：`gap-observation-worker-process-name-from-profiles` pid 2179953、`gap-quay-multi-workspace-warmup-coordinator` pid 2200460 ⇒ 改动后的扫描在真实 `/proc` 上仍能读到活 worker，且 root 隔离生效（claudecodeui root **不含**这两个）。
- **未取到自然生产样本**：执行窗口内 `pgrep -f '^claude .*-n claudecodeui-task-worker'` 恒为 0（锚定 argv[0] 的谓词，排除本次会话里提到该名字的 shell/git 文本）；claudecodeui 自己的 driver 回合 03:40:44Z / 03:48:37Z / 03:53:07Z 均为 `pool-empty (no dispatchable candidate in the ready pool)`、`in_flight_tasks=[]`，最近一个 worker 在 03:17:38Z–03:38:04Z 已结束。⇒ **「claudecodeui 在飞时读到其 taskId」这一条本轮没有自然窗口，fixture 不作为该条的替代证据，也不声称它已生产验证。**已生产验证的是：真实载体解析、真实双 worker 扫描、两 root 同刻隔离。

### AC6 — 门与静态检查（全部在本 worktree 上）
- `bash <WT>/scripts/test.sh --for-task gap-observation-worker-process-name-from-profiles --allow-thin` ⇒ exit 0（合并 develop 4ecbfc390 之后重跑，153 tests / 153 pass / 0 fail；日志 `/tmp/scoped-gate-4.log`）。首次 exit 3 是 `PREBUILT_DIST_MISSING`（新 worktree 无 dist），按门提示在 worktree 内构建 `packages/quay/dist` + `packages/quay-native/dist` 并 `sync-vendor.sh --sync-dist` 后转绿——不是测试失败。
- `worker-driver.ts --verify-run` ⇒ `exitCode=0, classification=green`，argv 与上面 scoped 门逐字相同。
- `anti-drift-touches-check.ts --task … --worktree <WT> --merge-target develop` ⇒ `ANTI-DRIFT OK … all within declared Touches`（Touches 已补 `packages/quay/test/observation-worktree-namespace.test.mjs`：该文件 pin 的正是同一 `/proc` 扫描的 root 隔离，改动后必须显式传入 worker 名以保持其宿主无关性）。
- `fan-in-ac-completion-gate.ts --task … --worktree <WT> --json` ⇒ `{"ok":true,"checked":6,"total":6}`。
- `tsc -p packages/quay/tsconfig.json --noEmit` ⇒ exit 0。
- `registry-bare-filename-scan.ts --check --root <WT>` ⇒ exit 0（PASS，dead set 内 0 命中）。

### 5b — 同一原则的其它适用点（grep 结果；③ 不在本任务范围，未改）
`grep -rn 'quay-task-worker' packages/quay/src plugin/scripts`（排除纯注释）命中 3 处可执行字面量：
1. `packages/quay/src/observation/model.ts` 的 `WORKER_PROCESS_NAME` —— 本任务改为**兼容缺省**（由 root 的 profiles 驱动）。
2. `packages/quay/src/init.ts:1852` 的 `"    name: quay-task-worker"` —— **正确**：那是 quay 自己项目的 profiles 脚手架文本。
3. `plugin/scripts/effective-capacity-probe.ts:880` `cl.includes("quay-task-worker")` —— **同类缺陷、未修**：fleet 并发测量的 `worker` 维度对改名项目（claudecodeui / quay-fleet）恒不命中 ⇒ 读数偏低，且与「真的没有 worker」同形（硬规则 3b/4b）。它属插件侧容量观测，超出本任务「只修 Core 观测层」的范围，故按 5b 记录而不扩大 diff。
插件侧其余存活探测（`driver-shared.ts` 的 `resolveWorkerProcessName`、`worker-driver.ts` 的 `enumerateLiveWorkerCmdlines` / `hasLiveWorkerForTask` / `findLiveWorkerPid`、`duration-report.ts`）已由 `gap-reconcile-finalizes-live-worker-as-exited-and-double-dispatches-same-task` 改为按 root 解析，无需重复修。

### ADR-007 暗轴记录
- L_D archguard: scopes=6 evaluated=6 entitySccCount=0 directoryCycleCount=0 maxInDegree=787 verdict=PASS
- L_G archguard: cycles=0（同一跑次；`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .` 于本 worktree，exit 0，2026-12-18）

## Touches
- packages/quay/src/observation/liveness.ts
- packages/quay/src/observation/model.ts
- packages/quay/test/observation.test.mjs
- packages/quay/test/cli-live.test.mjs
- packages/quay/test/observation-worktree-namespace.test.mjs
- tasks/gap-observation-worker-process-name-from-profiles.md