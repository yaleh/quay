---
id: gap-resource-gate-cpu-limit-override-retire-ordered
title: 按次序回退 anchor 的 RESOURCE_GATE_CPU_LIMIT=85：先落测试面隔离，等结构性修复与 PSI<60 后重启
status: todo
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
宿主 PSI 长期高于默认阈值：2026-12-11 实测 `/proc/pressure/cpu` some avg10=70.75 / avg60=72.30 / avg300=73.79，而 `resource-gate.sh` 默认 CPU limit=60 ⇒ 默认判据下 gate exit 1（WAIT），派发与 promotion 都会被挡。为维持落地，2026-12-11T06:26:41Z 以 `RESOURCE_GATE_CPU_LIMIT=85` 重启 anchor（旧 pid 3934813 → 当前 4032910），`.quay/worker-dispatch.json` 已把它记为「临时缓解，必须回退，⛔ 不得固化为默认」。

回退不能立即做：实测同一条 gate 命令 `env -u RESOURCE_GATE_CPU_LIMIT … --for full-suite` ⇒ `=> WAIT: CPU 饥饿` exit 1；`env RESOURCE_GATE_CPU_LIMIT=85 …` ⇒ `=> GO` exit 0。所以回退必须排在两个前置之后：(1) 测试面隔离（gap-resource-gate-test-surface-env-hermeticity，否则 anchor 仍带变量时测试红集继续被污染）；(2) 结构性修复 `gap-resource-gate-host-psi-starves-idle-workspace` 落地（读本 workspace 自身 cgroup 的 cpu.pressure），并观察到宿主 PSI 持续 < 60。本任务只做**有次序的运营回退**：不写代码、不改 gate 默认值、不复活 `.halt`。

**PARKED**（外部条件未满足前不得执行回退；前置是两个 depends_on 任务，触发条件是宿主 PSI 持续 <60）。
unpark 检查（任一时刻可跑，exit 0 = 环境已允许；不满足时如实写「未执行」，不得 done）：
```bash
avg=$(awk -F'[ =]' '/^some/{print $3}' /proc/pressure/cpu | cut -d. -f1)
env_now=$(tr '\0' '\n' < /proc/$(cat .quay/anchor.pid)/environ 2>/dev/null | grep -c '^RESOURCE_GATE_CPU_LIMIT=' || true)
echo "some_avg10=${avg} anchor_has_override=${env_now}"; [ "${avg:-999}" -lt 60 ] && [ "${env_now:-1}" -eq 0 ]
```

## AC
- [ ] AC1（前置一）：`gap-resource-gate-test-surface-env-hermeticity` 已 done，且其修复在 develop 上可见（`git show develop:scripts/test.sh` 含 unset 行）。
- [ ] AC2（前置二）：`gap-resource-gate-host-psi-starves-idle-workspace` 已 done，且生产 gate 的主判据已改为读本 workspace 自身 cgroup 的 `cpu.pressure`（贴出该任务落地的可核命令与读数）。
- [ ] AC3（外部触发条件，`（待外部）`）：宿主 `/proc/pressure/cpu` 的 some avg10 **持续** < 60（≥6 次采样、间隔 ≥5 分钟、跨度 ≥30 分钟，取 max < 60）；贴出每次采样时间与数值。条件不满足时本任务保持未完成。
- [ ] AC4（执行回退）：用不带 `RESOURCE_GATE_CPU_LIMIT` 的环境重启 anchor（`driver-anchor.ts __anchor --root /data/home/yale/work/quay --takeover <旧 pid>` 同款配方，env 中显式 `env -u RESOURCE_GATE_CPU_LIMIT`）；记录旧/新 pid，并核 `tr '\0' '\n' < /proc/<新 pid>/environ | grep -c '^RESOURCE_GATE_CPU_LIMIT='` = 0；同刻 `bash plugin/scripts/resource-gate.sh --for full-suite` 的 verdict 与 PSI 一致（GO）。
- [ ] AC5（负控制）：若 AC3 未满足，**不得**重启 anchor；把当时读数与「未执行原因」写进任务体，任务保持未完成（⛔ 不以「已注意到」或计划代替执行）。

## DoD
- [ ] AC1–AC5 以实跑读数裁决；AC3 的采样表与 AC4 的 before/after env 读数都在任务体里。
- [ ] 真实对象操作：回退后的 anchor 是一个真实进程（新 pid），其 `/proc/<pid>/environ` 无该变量；不是只改文档或计划。
- [ ] 若外部条件一直不满足，本任务停在未完成并明确写「等待：宿主 PSI 持续 <60」，不得 done。

## Touches
- `tasks/gap-resource-gate-cpu-limit-override-retire-ordered.md`
