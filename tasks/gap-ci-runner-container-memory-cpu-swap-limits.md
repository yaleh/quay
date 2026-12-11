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
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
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

- [x] `docker inspect gh-runner-quay --format '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.PidsLimit}} {{.HostConfig.CpusetCpus}} {{.HostConfig.NanoCpus}}'` 满足：`Memory == MemorySwap == 68719476736`、`PidsLimit == 4096`；CPU 臂为 `CpusetCpus` 非空且恰 32 个 CPU，或默认 node 满足下一条。 **Evidence:** 部署后 `68719476736 68719476736 4096 0-31 32000000000`（部署前同一命令：`68719476736 137438953472 <no value>  32000000000`）。cgroup 侧同步：`memory.max=68719476736`、`memory.swap.max=0`、`pids.max=4096`、`cpuset.cpus.effective=0-31`、`cpu.max=3200000 100000`（部署前分别是 `…/68719476736/303379/0-127/3200000 100000`）。
- [x] `docker exec gh-runner-quay node -e 'console.log(process.version, require("os").availableParallelism())'` 的并行度 ≤ 32（默认 node；由镜像 node 版本或 cpuset 二者之一保证）。 **Evidence:** `v18.19.1 32`；同容器 `nproc=32`、`Cpus_allowed_list: 0-31`。**能取假（负控制）**：同一镜像、同一宿主、只去掉 `--cpuset-cpus` 的掷弃容器 ⇒ `nproc=128` 且 `availableParallelism=128` —— 32 是 cpuset 造成的，不是镜像自带。
- [x] 容器 `cat /sys/fs/cgroup/system.slice/docker-<id>.scope/memory.swap.max` 为 0（或 `memory.swap.current` 在一次真实 job 期间恒为 0），证明 swap 逃逸已被机制移除而不是靠运气。 **Evidence:** 运行中的容器 `memory.swap.max = 0`、`memory.swap.current = 0`（部署前 `memory.swap.max=68719476736`）。机制先在掷弃容器上验过：`--memory=64m --memory-swap=64m` ⇒ `memory.swap.max=0`（同时 `pids.max=4096`、`cpuset.cpus.effective=0-31`）。
- [x] 真实 CI `test` job 在新配置下跑完并记录 run id 与耗时；容器 `memory.peak` 与 `memory.events.local` 的 `oom_kill` 读数写入 Evidence（预期 0）。 **Evidence:** run **48724039829**（post-fix 镜像）`test` job 05:55:39→05:59:40 = **4m01s**，正常收尾（`Process completed with exit code 1`，失败项与旧容器 run 48715265909 逐项同形：`AC3: inherited mode records the measured job ceiling…` / `② AC4 negative control: a read-only workspace…` / `REAL cgroup negative control…` ⇒ 是 develop 既有红，不是本改动引入）；run 48724306191（task 分支 dispatch）完成于 42s（`resource-gate` 按 PSI 判 WAIT）。容器读数：完整 `test` job 期间 `memory.peak=6498439168`（6.05 GiB / 64 GiB）、`memory.events.local` 的 `oom_kill=0`、`pids.events` 的 `max=0`（4096 从未限到）；post-fix dispatch 运行 `memory.peak=1618 MiB`、`pids.current` ≤120、`oom_kill=0`。
- [x] 仓库内 `.github/runner/gh-runner-quay.service` 与宿主 `systemctl --user cat gh-runner-quay.service` 的 ExecStart 资源段逐字一致（`diff` 可执行且无输出）。 **Evidence:** `diff <(sed -n '/^ExecStart=/,/quay-ci-runner:sysd$/p' .github/runner/gh-runner-quay.service) <(systemctl --user cat gh-runner-quay.service | sed -n '/^ExecStart=/,/quay-ci-runner:sysd$/p')` ⇒ 无输出（exit 0）；整文件 diff 只差 `systemctl cat` 自己加的首行 `# /home/yale/.config/systemd/user/gh-runner-quay.service`。

## Definition of Done

宿主 `gh-runner-quay` 以新标志真实重启，并在其上完成一次真实 CI `test` job；`docker inspect`、容器内 `os.availableParallelism()` 与 `memory.swap.max` 的读数满足 AC，且仓库里有一份与宿主逐字一致的单元配置。仅修改仓库文件、未在宿主生效不算完成。

## Evidence

**CPU 臂选 `--cpuset-cpus=0-31`（Plan 第 2 步二选一），理由**：它让**所有**工具（`nproc`、`os.availableParallelism()`、shell、make、任何不经 setup-node 的 node）一致看到 32；换 node v24 只修 node（shell/make 仍按 128 放大 4 倍），还要重建发布门依赖的镜像。`--cpus=32` 保留作配额冗余（cpuset 若被移除，`cpu.max` 仍兜底）。

### 部署（宿主，2026-12-11 04:48 / 05:45 UTC 两次 restart）

```text
$ cp .github/runner/gh-runner-quay.service ~/.config/systemd/user/
$ systemctl --user daemon-reload && systemctl --user restart gh-runner-quay
$ docker inspect gh-runner-quay --format '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.PidsLimit}} {{.HostConfig.CpusetCpus}} {{.HostConfig.NanoCpus}}'
68719476736 68719476736 4096 0-31 32000000000          # 部署前：68719476736 137438953472 <no value>  32000000000
$ cat /sys/fs/cgroup/system.slice/docker-<id>.scope/{memory.max,memory.swap.max,pids.max,cpuset.cpus.effective,cpu.max}
68719476736 / 0 / 4096 / 0-31 / 3200000 100000         # 部署前：68719476736 / 68719476736 / 303379 / 0-127 / 3200000 100000
```

### 机制（部署前在掷弃容器上先验，硬规则 4 推论四）

```text
$ docker run --rm --cpuset-cpus=0-31 --entrypoint sh quay-ci-runner:sysd -c 'nproc; node -e "…availableParallelism()"'
32
v18.19.1 32
$ docker run --rm --entrypoint sh quay-ci-runner:sysd -c 'nproc; node -e "…availableParallelism()"'   # 负控制：去掉 cpuset
128
v18.19.1 128
$ docker run --rm --memory=64m --memory-swap=64m --pids-limit=4096 --cpus=32 --cpuset-cpus=0-31 …     # 标志预验
MemorySwap=67108864  PidsLimit=4096  CpusetCpus=0-31;  memory.swap.max=0;  pids.max=4096;  cpuset.cpus.effective=0-31
```

### 新发现的第 8 个 trap：`--pids-limit=4096` ⇒ 容器内 `DefaultTasksMax=614`（已修）

容器内 systemd 把 `DefaultTasksMax` 推成 **614**（15% × 4096），于是 `gh-runner.service` 及其全部测试子进程被卡在 614 个 task；套件实测 pid 峰值 ~650 ⇒ `fork` 返回 EAGAIN ⇒ runner 掉线、job 报 **"Out of memory."** 且**日志为空**（run 48721354659；dmesg 逐字：`cgroup: fork rejected by pids controller in …/run-r97391f14f480446a8ceb295536dc7db7.scope`）。
修法：`.github/runner/Dockerfile` 里写 `gh-runner.service` 的 `[Service]` 加 `TasksMax=infinity`（容器级 `pids.max=4096` 仍是 AC1 要的兜底；614 是这个数字的意外派生，不是第二套策略），并加构建期断言 p6 钉住该行。重建镜像 + restart 后：容器内 `systemctl show gh-runner.service -p TasksMax` = **infinity**（部署前 = **614**）。修复后的真实 job（run 48724039829）正常收尾。

### 事故与处置（如实记录）

1. 第一次 restart 杀掉了一个在飞的 CI job（run 48715789785 的 `test`；annotation 逐字 = "The self-hosted runner lost communication with the server"）。已 `gh run rerun --failed` 修复；该 rerun 随后被 develop 的 concurrency 组按 pending 语义取消。
2. 两次 suite 挂起（run 48717406230 static 阶段、run 48720492636 test 阶段）：全部进程 0 CPU、阻塞在 `checker-mutation-check` 的 case 上，17/12 分钟后取消。**假说（未验证，硬规则 4 推论四）**：与上面的 `fork` EAGAIN 同源——`spawn` 的子进程永不出现则 `child.on("close")` 永不触发。修复后未再出现（样本：3 个 job 正常收尾）。
3. 多次 dispatched run 被 `resource-gate` 按 PSI 判 WAIT 短路（宿主被本地 fleet 压到 `cpu_stall(some avg300)=64.47`，而门限是 60）——资源门的正确行为，不是本任务的缺陷。

### 自检（worktree，已 merge develop）

```text
$ bash scripts/test.sh --for-task gap-ci-runner-container-memory-cpu-swap-limits --allow-thin
SCOPED_EXIT=0
$ node …/worker-driver.ts --verify-run --task … --worktree …
{"exitCode":0,"classification":"green","mustFix":[],"baselineRed":[],"failures":[]}
$ node …/anti-drift-touches-check.ts --task … --worktree … --merge-target develop
ANTI-DRIFT OK: … 2 actual file(s), all within declared Touches (3 glob(s))
```

该轴仍暗,理由:L_D/L_G 是 packages/ 的依赖结构/上帝包仪器；本任务只改 .github/runner 下的宿主 systemd 单元与镜像定义（无 import 图改动），该轴无被测对象。

## Touches

- .github/runner/gh-runner-quay.service (new)
- .github/runner/Dockerfile
- tasks/gap-ci-runner-container-memory-cpu-swap-limits.md

## Blocker

**2026-12-11T06:13:55.321Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=resource-gate-wait ts=2026-12-11T06:15:17.317Z reason="resource gate says WAIT — => WAIT: CPU 饥饿（some avg10 >= 60）。重型测试在此负载下会超时（实测 48.8s vs 隔离 2.0s）" — no test was executed by this round
- run_id：wk-prod-anchor
