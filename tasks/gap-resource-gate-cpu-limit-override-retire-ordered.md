---
id: gap-resource-gate-cpu-limit-override-retire-ordered
title: 按次序回退 anchor 的 RESOURCE_GATE_CPU_LIMIT=85：先落测试面隔离，等结构性修复与 PSI<60 后重启
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-resource-gate-host-psi-starves-idle-workspace
---
## Finding
宿主 PSI 长期高于默认阈值：2026-12-11 实测 `/proc/pressure/cpu` some avg10=70.75 / avg60=72.30 / avg300=73.79，而 `resource-gate.sh` 默认 CPU limit=60 ⇒ 默认判据下 gate exit 1（WAIT），派发与 promotion 都会被挡。为维持落地，2026-12-11T06:26:41Z 以 `RESOURCE_GATE_CPU_LIMIT=85` 重启 anchor（旧 pid 3934813 → 新 pid 见 `.quay/anchor.pid`），`.quay/worker-dispatch.json` 已把它记为「临时缓解，必须回退，⛔ 不得固化为默认」。

结构性修复 `gap-resource-gate-host-psi-starves-idle-workspace` 已落地：gate 现在读本 cgroup 自己的 `cpu.pressure`，并在本 cgroup 空闲时给出 `=> GO: own-cgroup-idle`。2026-12-11 实测（anchor 自己的 cgroup、默认 limit、`RESOURCE_GATE_TEST_CGROUP_DIR` 只读 seam）连续 3 次都是 GO（own_psi=0.00、runq=32–71 < nproc=128、own_throttled=not-limited），宿主 some avg10=72–74 仍高于 60。⇒ 回退的阻塞面已从「宿主 PSI」缩小为两个：测试面隔离（A）尚未落地、以及回退前必须做的 6×6min 生产 gate 采样。

本任务执行时的实况（2026-12-11T10:21–10:54Z）：两条 `depends_on` 均已 done（AC1/AC2 见下），前置 `anchor_has_override == 1` 成立，6 次采样全部 GO ⇒ 已按次序执行回退。`anchor_has_override == 0` 是**回退后的后置条件**，⛔ 不是 unpark 前置（前置必须是「确实还有 override 可退」= `== 1`）。

## unpark 检查（机械条件与判据）

前置（exit 0 才进入采样）：live anchor 的环境里确实带 `RESOURCE_GATE_CPU_LIMIT`（有东西可退）。

```bash
AID=$(cat .quay/anchor.pid)
CG="/sys/fs/cgroup$(awk -F: '$1==0{print $3}' /proc/$AID/cgroup)"
tr '\0' '\n' < /proc/$AID/environ | grep -q '^RESOURCE_GATE_CPU_LIMIT='
```

阶段 1（回退前采样，AC3 本体）：把进程写进 anchor 的 systemd scope 是侵入性的，且 `own_cgroup_path()` 读 `/proc/self/cgroup` ⇒ 从普通 shell 会测错 cgroup。改用只读 seam `RESOURCE_GATE_TEST_CGROUP_DIR="$CG"`，并**断言输出里的 `own_cgroup=` 等于 `$CG`**。6 次采样、间隔 6 分钟（跨度 30 分钟），每次记录 `ts / runq / own_psi / own_throttled / verdict`，全部必须 `=> GO`；任一 WAIT ⇒ 不执行回退。

```bash
AID=$(cat .quay/anchor.pid); CG="/sys/fs/cgroup$(awk -F: '$1==0{print $3}' /proc/$AID/cgroup)"
for i in $(seq 1 6); do
  out=$(env -u RESOURCE_GATE_CPU_LIMIT RESOURCE_GATE_TEST_CGROUP_DIR="$CG" \
        bash plugin/scripts/resource-gate.sh --for full-suite 2>&1)
  own=$(printf '%s\n' "$out" | sed -n 's/^own_cpu_psi(some avg10)=\([^ ]*\).*/\1/p')
  thr=$(printf '%s\n' "$out" | sed -n 's/.*own_throttled=\([^ ]*\).*/\1/p')
  runq=$(printf '%s\n' "$out" | sed -n 's/^runq(R+D)=\([0-9]*\).*/\1/p')
  v=$(printf '%s\n' "$out" | tail -1)
  printf '%s own_psi=%s own_throttled=%s runq=%s %s\n' "$(date -u +%FT%TZ)" "$own" "$thr" "$runq" "$v" | tee -a /tmp/ac-anchor-revert-samples.txt
  printf '%s\n' "$out" | grep -Fq "own_cgroup=$CG  " || exit 1
  printf '%s' "$v" | grep -q '=> GO' || exit 1
  [ "$i" -lt 6 ] && sleep 360
done
```

⚠️ harness 对前台 `sleep` 有拦截：执行时把该循环作为后台命令跑（或 `timeout 2100` 后台跑），⛔ 不要在前台 sleep。

阶段 2（回退后置，AC4）：只有在阶段 1 全部 GO 之后才重启 anchor（`env -u RESOURCE_GATE_CPU_LIMIT`），然后单独核：

```bash
NEW=$(cat .quay/anchor.pid)
tr '\0' '\n' < /proc/$NEW/environ | grep -c '^RESOURCE_GATE_CPU_LIMIT='   # 期望 0
NCG="/sys/fs/cgroup$(awk -F: '$1==0{print $3}' /proc/$NEW/cgroup)"
env -u RESOURCE_GATE_CPU_LIMIT RESOURCE_GATE_TEST_CGROUP_DIR="$NCG" \
  bash plugin/scripts/resource-gate.sh --for full-suite | tail -1     # 期望 => GO
```

## AC
- [x] AC1（前置一）：`gap-resource-gate-test-surface-env-hermeticity` 已 done，且其修复在 develop 上可见（`git show develop:scripts/test.sh` 含 unset 行）。
- [x] AC2（前置二）：`gap-resource-gate-host-psi-starves-idle-workspace` 已 done，且生产 gate 的主判据已改为读本 workspace 自身 cgroup 的 `cpu.pressure`（贴出该任务落地的可核命令与读数）。
- [x] AC3（回退前采样的生产判据）：前置 `anchor_has_override == 1`（`tr '\0' '\n' < /proc/$(cat .quay/anchor.pid)/environ | grep -q '^RESOURCE_GATE_CPU_LIMIT='`）；随后在 anchor 的 cgroup 内用只读 seam `RESOURCE_GATE_TEST_CGROUP_DIR` 采样 **6 次、间隔 6 分钟（跨度 ≥30 分钟）**，每次记录 `ts / runq / own_psi / own_throttled / verdict`，**全部 `=> GO`**，且每次输出里的 `own_cgroup` 等于 `/sys/fs/cgroup` + anchor 的 `/proc/<pid>/cgroup` 路径。任一 WAIT ⇒ 不执行回退，重新盖上 `**PARKED**` 并保持未完成（贴出采样表）。
- [x] AC4（执行回退 + 后置核）：阶段 1 全 GO 后，用不带 `RESOURCE_GATE_CPU_LIMIT` 的环境重启 anchor（`driver-anchor.ts __anchor --root /data/home/yale/work/quay --takeover <旧 pid>` 同款配方，env 中显式 `env -u RESOURCE_GATE_CPU_LIMIT`）；记录旧/新 pid；核 `tr '\0' '\n' < /proc/<新 pid>/environ | grep -c '^RESOURCE_GATE_CPU_LIMIT='` = **0**，且在新 anchor cgroup 下默认 limit 的 gate 输出 `=> GO`。
- [x] AC5（负控制）：前置 `anchor_has_override == 1` 不成立（无东西可退）或任一采样为 WAIT ⇒ **不得重启 anchor**；把当时读数与「未执行原因」写进任务体，重新盖上 `**PARKED**` 标记，任务保持未完成（⛔ 不以「已注意到」或计划代替执行）。

## 验证记录（实跑读数）

### AC1 — 前置一：测试面隔离已 done 且修复在 develop 可见
```
$ git show develop:tasks/gap-resource-gate-test-surface-env-hermeticity.md | grep -m1 '^status:'
status: done
$ git show develop:scripts/test.sh | grep -n 'unset RESOURCE_GATE_CPU_LIMIT'
1075:  export QUAY_TEST_SUITE=1; unset RESOURCE_GATE_CPU_LIMIT RESOURCE_GATE_MEM_LIMIT_MB RESOURCE_GATE_LOAD_OVER_FACTOR RESOURCE_GATE_WORKTREE_LOAD_MIN RESOURCE_GATE_WORKTREE_PRIORITY_CEILING
$ git log --oneline -1 develop -- scripts/test.sh
3934e9847 fix(resource-gate): make the test surface hermetic against production dispatch knobs
```
（该 unset 在 `mark_nested()` 的 exec-to-node 边界，`PRODUCTION_GATE_KNOBS` 五个旋钮一并清掉。）

### AC2 — 前置二：生产 gate 主判据已改为读本 cgroup 的 cpu.pressure
```
$ git show develop:tasks/gap-resource-gate-host-psi-starves-idle-workspace.md | grep -m1 '^status:'
status: done
$ git show develop:plugin/scripts/resource-gate.sh | grep -n 'own_cgroup_dir=\|=> GO: own-cgroup-idle'
451:own_cgroup_dir="${RESOURCE_GATE_TEST_CGROUP_DIR:-/sys/fs/cgroup$(own_cgroup_path)}"
452:own_psi="$(read_own_cpu_psi "${own_cgroup_dir}")"      # 读 <own cgroup>/cpu.pressure
584:  printf -v REASON '=> GO: own-cgroup-idle（本 cgroup 空闲，非「资源充足」）— ...'
$ git log --oneline -2 develop -- plugin/scripts/resource-gate.sh
8c04cc776 resource-gate: record caller cgroup evidence
9dbc45309 resource-gate: read own cgroup PSI beside the host aggregate (own-cgroup-idle GO)
```
实跑（默认 limit、宿主 some avg10 已越 60，仍按 own-cgroup-idle 判 GO）：
```
cpu_stall(some avg10)=73.06  [limit 60]   WAIT      # 宿主聚合分项
own_cpu_psi(some avg10)=0.00  [own-idle band < 1] own-idle
=> GO: own-cgroup-idle — 宿主 some avg10=73.06 >= 60 来自其他 cgroup；本 cgroup cpu.pressure some avg10=0.00 < 1、runq=49 < nproc=128、own_throttled=not-limited
```

### AC3 — 前置 + 6×6min 采样（anchor pid 1219726，cgroup `quay-anchor-quay-1796981298809.scope`）
前置：`anchor_has_override=1`（采样头 2026-12-11T10:21:19Z；回退执行器同时记录 `old_env_has_override:true`）。
`own_cgroup` 六次完全相同 = `/sys/fs/cgroup/user.slice/user-1004.slice/user@1004.service/app.slice/quay-anchor-quay-1796981298809.scope`
（= `/sys/fs/cgroup` + `/proc/1219726/cgroup` 的 `0::` 路径；下表省略公共前缀）。

| # | ts (UTC) | runq (nproc=128) | own_psi | own_throttled | host some avg10 | verdict |
|---|---|---|---|---|---|---|
| 1 | 2026-12-11T10:21:22Z | 66 | 0.00 | not-limited | 64.67 | => GO: own-cgroup-idle |
| 2 | 2026-12-11T10:27:24Z | 40 | 0.00 | not-limited | 73.08 | => GO: own-cgroup-idle |
| 3 | 2026-12-11T10:33:26Z | 15 | 0.00 | not-limited | 78.93 | => GO: own-cgroup-idle |
| 4 | 2026-12-11T10:39:28Z | 15 | 0.00 | not-limited | 79.24 | => GO: own-cgroup-idle |
| 5 | 2026-12-11T10:45:31Z | 7 | 0.00 | not-limited | 78.56 | => GO: own-cgroup-idle |
| 6 | 2026-12-11T10:51:34Z | 10 | 0.00 | not-limited | 77.60 | => GO: own-cgroup-idle |

跨度 10:21:22Z → 10:51:34Z = **30 分 12 秒**（≥30 分钟），6/6 `=> GO`，零 WAIT。首未被任何非 GO 打断；
采样脚本对非 GO 的处置是 `fail=1; break` + exit 1（不执行回退）。

### AC4 — 执行回退 + 后置核
配方 = `driver-runtime.spawnAnchor(root, {takeoverPid: <旧 pid>})`（与手写
`driver-anchor.ts __anchor --root /data/home/yale/work/quay --takeover <旧 pid>` 同一码路，含 systemd scope 包络），
执行器在独立 transient scope（`quay-ac4-revert-20261211T105144Z.scope`）里以 `env -u RESOURCE_GATE_CPU_LIMIT` 运行。
```
pre          old_pid=1219726  old_alive=true  old_env_has_override=true  helper_env_has_override=null
spawned      new_pid=3349074 takeover_of=1219726   (2026-12-11T10:51:44.831Z)
sigterm-sent old_pid=1219726                        (10:51:45.833Z)
old-anchor   exited=true waited_ms=142137          (10:54:07.970Z)
post         anchor_pid_file=3349074 matches=true  new_alive=true  new_env_has_override=false
```
旧/新 pid：**1219726 → 3349074**。后置核（独立于执行器自报）：
```
$ NEW=$(cat .quay/anchor.pid); echo $NEW
3349074
$ tr '\0' '\n' < /proc/3349074/environ | grep -c '^RESOURCE_GATE_CPU_LIMIT='
0
$ tr '\0' '\n' < /proc/3349074/environ | grep '^RESOURCE_GATE_'      # 空输出（五个旋钮一个都没有）
$ NCG="/sys/fs/cgroup$(awk -F: '$1==0{print $3}' /proc/3349074/cgroup)"   # = .../quay-anchor-quay-1796986304827.scope
$ env -u RESOURCE_GATE_CPU_LIMIT RESOURCE_GATE_TEST_CGROUP_DIR="$NCG" bash plugin/scripts/resource-gate.sh --for full-suite | tail -1
=> GO: own-cgroup-idle（本 cgroup 空闲，非「资源充足」）— 宿主 some avg10=72.75 >= 60 来自其他 cgroup；本 cgroup cpu.pressure some avg10=0.00 < 1、runq=49 < nproc=128、own_throttled=not-limited ⇒ 本 workspace 不会跑慢
```
新 anchor 的 `.quay/anchor.json`：`pid=3349074`、`startedAt=2026-12-11T10:54:07.713Z`、
`kinds=[promotion,worker,outer,goal,quality,meta]`、`unit=quay-anchor-quay-1796986304827.scope`；
`.quay/{worker,outer}-driver.pid` 均为 3349074。
交接记录 `.quay/anchor-takeover.json` = `taken-over-after-abandon`（waited 142629ms > budget 140500ms）：
按 `driver-anchor.ts` 的三态定义，这只是**分类**（等待超预算后旧 pid 才退出），⛔ 不是交接失败——
旧 pid 已退出、新 anchor 已接管、无双派发；旧 anchor 自身退出记录 `exitKind=graceful-stop reason=shutdown-grace-exceeded`（在飞 worker 子进程按 SPEC §6.9 inv.3 不被杀）。

### AC5 — 负控制（已评估，未触发）
- 前置读数：`anchor_has_override == 1`（10:21:19Z 采样头 + 10:51:44.783Z 执行器 `old_env_has_override:true`）⇒ 「无东西可退」这一臂不成立。
- 采样读数：6/6 GO ⇒ 「任一采样为 WAIT」这一臂不成立。
- 两条谓词都是**可取假**的（同一条命令、反向输入、反向结果）：回退后对**新** pid 跑同一前置命令返回 **0**
  （上面 AC4 后置核），⇒ 它区分「有 override 可退 / 无 override 可退」，不是恒真读数。
- 采样器的 WAIT 臂（`! grep -q '=> GO' ⇒ fail=1; break; exit 1`）本轮未触发；触发时其落痕是采样表里的
  `NON-GO sample=N verdict=...` 行 + exit 1，⛔ 不会进入阶段 2。

### ADR-007 暗轴记录
该轴仍暗,理由:本任务只改任务体并重启一个生产进程（零代码/依赖/模块边界变更），不新增依赖边、不改 L_D/L_G 所测结构，故无该轴可测增量

## DoD
- [x] AC1–AC5 以实跑读数裁决；AC3 的 6 次采样表（含 runq/own_psi/own_throttled/verdict/own_cgroup）与 AC4 的 before/after env 读数都在任务体里。
- [x] 真实对象操作：回退后的 anchor 是一个真实进程（新 pid），其 `/proc/<pid>/environ` 无该变量；不是只改文档或计划。
- [x] 若外部条件（采样任一 WAIT）持续不满足，本任务停在未完成、重新 PARKED 并明确写「等待：默认 limit 下 6×6min 全 GO」，不得 done。（本轮条件满足，未走该分支。）

## Touches
- `tasks/gap-resource-gate-cpu-limit-override-retire-ordered.md`
