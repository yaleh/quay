---
id: gap-ci-runner-container-memory-cpu-swap-limits
title: CI runner 容器 --memory=64g 却额外开 64 GiB swap，且 --cpus=32 不设 cpuset（默认 node
  v18 读成 128 核）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal

**实测（2026-12-11）**：宿主 `~/.config/systemd/user/gh-runner-quay.service` 的 ExecStart 是 `docker run … --cpus=32 --memory=64g …`。`docker inspect gh-runner-quay` 回读：`Memory=68719476736`（64 GiB）、`MemorySwap=137438953472`（128 GiB ⇒ 容器可再吃 64 GiB swap）、`NanoCpus=32000000000`、`CpusetCpus=""`、`PidsLimit=null`；容器 cgroup `cpu.max=3200000 100000`，容器内 `memory.swap.max` 也是 64 GiB。

三个读数说明这套配置与「确定性 CI」不一致：

1. **swap 逃逸**：宿主 swap 已 31/31 GiB 用满，而容器仍可再逃逸 64 GiB swap；CI 需要的是 64 GiB 触顶即 OOM，而不是把宿主 swap 拖进抖动。当前 `memory.swap.current=13 MB` 只是还没遇上尖峰，不代表不会发生。
2. **CPU 配额不进入 affinity**：`--cpus=32` 只写 `cpu.max`，容器内 `nproc` 仍返回 128；镜像默认 `node v18.19.1` 的 `os.availableParallelism()` 返回 128，而 CI setup-node 24 返回 32。任何不经 setup-node 的工具（shell、make、其他 node）都会按 128 放大 4 倍。
3. **无 pids 上限**：`PidsLimit=null`；测试里已有 `TasksMax` 负控制，但容器级没有兜底。

容器**没有**内存不足：`memory.peak=10.31 GiB / 64 GiB`、`memory.events.local` oom_kill=0，所以本任务**不上调内存**，只收敛配置。另记：`os.totalmem()` 在容器内仍读宿主 247 GiB，但 build scope 的 slot 预算被 parent `memory.max`（64 GiB）钳住，不在本任务范围。

## Plan

1. 把 runner 的声明式配置收进仓库、让它在评审里可见：新增 `.github/runner/gh-runner-quay.service`（与宿主单元同文，token 的 `--env-file` 写法不变），并在 `.github/runner/Dockerfile` 头部记录「宿主单元复制自该文件」。
2. 宿主应用：`--memory=64g --memory-swap=64g`（不额外开 swap）、`--pids-limit=4096`；CPU 二选一：`--cpuset-cpus=0-31`（所有工具一致看到 32）**或**重建镜像把默认 node 换成 v24（`availableParallelism` 按 cgroup 配额返回 32）。必须写明选了哪条与为什么。
3. `systemctl --user daemon-reload && systemctl --user restart gh-runner-quay`，等 runner 重新上线；触发一次真实 CI `test` job。
4. 采集回读并记录（见 AC）；容器重启后 runner 短暂 offline/冲突按 Dockerfile 记录的已知窗口等待，不当作缺陷。

## Acceptance Criteria

- [ ] `docker inspect gh-runner-quay --format '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.PidsLimit}} {{.HostConfig.CpusetCpus}} {{.HostConfig.NanoCpus}}'` 满足：`Memory == MemorySwap == 68719476736`、`PidsLimit == 4096`；CPU 臂为 `CpusetCpus` 非空且恰 32 个 CPU，或默认 node 满足下一条。
- [ ] `docker exec gh-runner-quay node -e 'console.log(process.version, require("os").availableParallelism())'` 的并行度 ≤ 32（默认 node；由镜像 node 版本或 cpuset 二者之一保证）。
- [ ] 容器 `cat /sys/fs/cgroup/system.slice/docker-<id>.scope/memory.swap.max` 为 0（或 `memory.swap.current` 在一次真实 job 期间恒为 0），证明 swap 逃逸已被机制移除而不是靠运气。
- [ ] 真实 CI `test` job 在新配置下跑完并记录 run id 与耗时；容器 `memory.peak` 与 `memory.events.local` 的 `oom_kill` 读数写入 Evidence（预期 0）。
- [ ] 仓库内 `.github/runner/gh-runner-quay.service` 与宿主 `systemctl --user cat gh-runner-quay.service` 的 ExecStart 资源段逐字一致（`diff` 可执行且无输出）。

## Definition of Done

宿主 `gh-runner-quay` 以新标志真实重启，并在其上完成一次真实 CI `test` job；`docker inspect`、容器内 `os.availableParallelism()` 与 `memory.swap.max` 的读数满足 AC，且仓库里有一份与宿主逐字一致的单元配置。仅修改仓库文件、未在宿主生效不算完成。

## Touches

- .github/runner/gh-runner-quay.service (new)
- .github/runner/Dockerfile
- tasks/gap-ci-runner-container-memory-cpu-swap-limits.md
