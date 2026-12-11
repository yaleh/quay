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
宿主 PSI 长期高于默认阈值：2026-12-11 实测 `/proc/pressure/cpu` some avg10=70.75 / avg60=72.30 / avg300=73.79，而 `resource-gate.sh` 默认 CPU limit=60 ⇒ 默认判据下 gate exit 1（WAIT），派发与 promotion 都会被挡。为维持落地，2026-12-11T06:26:41Z 以 `RESOURCE_GATE_CPU_LIMIT=85` 重启 anchor（旧 pid 3934813 → 当前 pid 见 `.quay/anchor.pid`），`.quay/worker-dispatch.json` 已把它记为「临时缓解，必须回退，⛔ 不得固化为默认」。

结构性修复 `gap-resource-gate-host-psi-starves-idle-workspace` 已落地：gate 现在读本 cgroup 自己的 `cpu.pressure`，并在本 cgroup 空闲时给出 `=> GO: own-cgroup-idle`。2026-12-11 实测（anchor 自己的 cgroup、默认 limit、`RESOURCE_GATE_TEST_CGROUP_DIR` 只读 seam）连续 3 次都是 GO（own_psi=0.00、runq=32–71 < nproc=128、own_throttled=not-limited），宿主 some avg10=72–74 仍高于 60。⇒ 回退的阻塞面已从「宿主 PSI」缩小为两个：测试面隔离（A）尚未落地、以及回退前必须做的 6×6min 生产 gate 采样。

本任务当前**不带** line-start 的 `**PARKED**` 标记（标记会同时挡住 `isParked` 派发与 `--apply` 晋升）；status 保持 `todo`，靠 `depends_on` 在 A 完成后由 promotion-driver 自动晋升。`anchor_has_override == 0` 是**回退后的后置条件**，⛔ 不是 unpark 前置（前置必须是「确实还有 override 可退」= `== 1`）。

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
- [ ] AC1（前置一）：`gap-resource-gate-test-surface-env-hermeticity` 已 done，且其修复在 develop 上可见（`git show develop:scripts/test.sh` 含 unset 行）。
- [ ] AC2（前置二）：`gap-resource-gate-host-psi-starves-idle-workspace` 已 done，且生产 gate 的主判据已改为读本 workspace 自身 cgroup 的 `cpu.pressure`（贴出该任务落地的可核命令与读数）。
- [ ] AC3（回退前采样的生产判据）：前置 `anchor_has_override == 1`（`tr '\0' '\n' < /proc/$(cat .quay/anchor.pid)/environ | grep -q '^RESOURCE_GATE_CPU_LIMIT='`）；随后在 anchor 的 cgroup 内用只读 seam `RESOURCE_GATE_TEST_CGROUP_DIR` 采样 **6 次、间隔 6 分钟（跨度 ≥30 分钟）**，每次记录 `ts / runq / own_psi / own_throttled / verdict`，**全部 `=> GO`**，且每次输出里的 `own_cgroup` 等于 `/sys/fs/cgroup` + anchor 的 `/proc/<pid>/cgroup` 路径。任一 WAIT ⇒ 不执行回退，重新盖上 `**PARKED**` 并保持未完成（贴出采样表）。
- [ ] AC4（执行回退 + 后置核）：阶段 1 全 GO 后，用不带 `RESOURCE_GATE_CPU_LIMIT` 的环境重启 anchor（`driver-anchor.ts __anchor --root /data/home/yale/work/quay --takeover <旧 pid>` 同款配方，env 中显式 `env -u RESOURCE_GATE_CPU_LIMIT`）；记录旧/新 pid；核 `tr '\0' '\n' < /proc/<新 pid>/environ | grep -c '^RESOURCE_GATE_CPU_LIMIT='` = **0**，且在新 anchor cgroup 下默认 limit 的 gate 输出 `=> GO`。
- [ ] AC5（负控制）：前置 `anchor_has_override == 1` 不成立（无东西可退）或任一采样为 WAIT ⇒ **不得重启 anchor**；把当时读数与「未执行原因」写进任务体，重新盖上 `**PARKED**` 标记，任务保持未完成（⛔ 不以「已注意到」或计划代替执行）。

## DoD
- [ ] AC1–AC5 以实跑读数裁决；AC3 的 6 次采样表（含 runq/own_psi/own_throttled/verdict/own_cgroup）与 AC4 的 before/after env 读数都在任务体里。
- [ ] 真实对象操作：回退后的 anchor 是一个真实进程（新 pid），其 `/proc/<pid>/environ` 无该变量；不是只改文档或计划。
- [ ] 若外部条件（采样任一 WAIT）持续不满足，本任务停在未完成、重新 PARKED 并明确写「等待：默认 limit 下 6×6min 全 GO」，不得 done。

## Touches
- `tasks/gap-resource-gate-cpu-limit-override-retire-ordered.md`
