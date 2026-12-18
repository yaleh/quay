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
- [ ] 使用 profiles fixture `roles.task-worker.name: claudecodeui-task-worker` 和真实形态 cmdline `-n claudecodeui-task-worker ... Task: MU-02. Repo root: /data/home/yale/work/claudecodeui.`，`workerTaskIdFromCmdline` / `workerRepoRootFromCmdline` 读回 `MU-02` 与 claudecodeui root；该输入在改动前必须因 `WORKER_PROCESS_NAME` 硬编码而读为未命中，形成 red-first 对照。
- [ ] 对一个含 claudecodeui worker、quay worker、其他项目 worker 的 fake `/proc`，`readLiveWorkerProcesses(procDir,{root:claudecodeuiRoot,workerProcessName:profileName})` 仅返回 claudecodeui worker；将 root 换为 quay root 后只返回 quay worker；不带 `Repo root:` 的旧/foreign cmdline 在 root-scoped 调用中被排除。
- [ ] profiles 文件缺失、YAML 非法、`roles.task-worker.name` 缺失/空值各有具名结果；不得把 parse/unreadable failure 与“成功解析后零 worker”共用一个判定值。Quay 自身缺省 profiles 仍可扫描 `quay-task-worker`。
- [ ] `node --test packages/quay/test/observation.test.mjs` 与 `node --test packages/quay/test/cli-live.test.mjs` 退出码均为 0；既有测试不删除、不跳过，测试数不减少。
- [ ] 在 claudecodeui 有 worker 活跃的真实窗口，使用 `quay driver live --root /data/home/yale/work/claudecodeui --json` 读到对应 taskId；同一时刻 Quay root 输出不包含该 worker。若执行窗口没有真实 worker，明确记录未取到自然生产样本，不以 fixture 冒充。
- [ ] `bash scripts/test.sh --for-task gap-observation-worker-process-name-from-profiles --allow-thin` 退出码为 0，且 `anti-drift-touches-check.ts` 报告所有实际变更在 Touches 内；packages/quay 类型检查通过。

## Definition of Done
Core 的所有 live worker cmdline 判定均由目标 workspace 的 task-worker profile 驱动，`quay-task-worker` 仅作为兼容缺省；root 隔离保持 fail-closed。red-first fixture 和两 root 负控通过，既有 `quay driver live` 只读出口在真实 claudecodeui worker 在飞时能读到任务；若当轮没有生产 worker，fixture 只证明实现，不声称生产载体验证已完成。

## Touches
- packages/quay/src/observation/liveness.ts
- packages/quay/src/observation/model.ts
- packages/quay/test/observation.test.mjs
- packages/quay/test/cli-live.test.mjs
- tasks/gap-observation-worker-process-name-from-profiles.md