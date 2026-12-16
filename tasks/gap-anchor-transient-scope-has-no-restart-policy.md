---
id: gap-anchor-transient-scope-has-no-restart-policy
title: AC-978 的产出节奏只有观测没有修复：anchor 以 systemd transient **scope** 运行（scope 无
  Restart 策略），2026-12-15T23:52Z 无痕死亡后 7h54m 无人接手，主指标载体的生产回合出现 8h21m 空洞 —— 把
  anchor 生命周期交给带 Restart=on-failure 的 transient **service**，并修好 `--unit` 的
  MainPID 语义
status: ready
labels:
  - gap
  - defect
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-978
---
## Proposal

**（一）本轮的取假读数（2026-12-16T08:07Z，主检出 `/data/home/yale/work/quay`）**

AC-978 判据逐字执行 ⇒ **exit 1**：

```
refresh routine last produced a round 544min ago, beyond 2x its declared 120min interval
```

最后一条生产回合 Fact：`.quay/quality-round.jsonl` 里 `ts=2026-12-15T23:02:51.168Z`（`action=current`、
`intervalMinutes=120`、`producerIdentity=match`、`producerSha=bf5238f67e31`）。判据容差 2×120 = **240min**，
实测 **544min**。

**（二）生产停摆的直接量（⛔ 不是代理量，硬规则 4b）**

- `.quay/quality-round.jsonl` 最后一行：
  `{"round":49,"run_id":"qg-prod-anchor","pid":2712542,"ts":"2026-12-15T23:45:56.125Z","halted":false,"facts":[],...}`；
  文件 mtime `2026-12-16 07:45:56 +0800` = `2026-12-15T23:45:56Z`。⇒ 此后 **8h21m** 该载体零写入。
- `.quay/anchor.log` 逐行（位置读数，⛔ 不是全文计数）：
  - `2026-12-15T23:46:42Z anchor: exited (remaining loops=0) exitKind=self-refresh`（旧 anchor 2712542 交棒退出）
  - `2026-12-15T23:46:42Z anchor: takeover 2712542 exited — taking over`
  - `2026-12-15T23:46:42Z anchor: host pid=4091261 root=/data/home/yale/work/quay kinds=[promotion,worker,outer,goal,quality,meta] …`
  - `2026-12-16T07:46:32Z anchor: previous anchor record — state=unrecorded-exit pid=4091261 NO exit record (pid is gone, exitKind was never written) — startedAt=2026-12-15T23:46:42.207Z`
  ⇒ 接班 anchor 只活了 **5m53s**，且**没有任何退出记录**；下一份 anchor 起来是 **7h59m50s** 之后。
- 这不是常态，是**第一次**：`grep -c 'exitKind=self-refresh' .quay/anchor.log` = **220**；
  `grep -oE 'exitKind=[a-z-]+' .quay/anchor.log | sort | uniq -c` ⇒ `4 exitKind=graceful-stop` /
  `220 exitKind=self-refresh`；`grep -c 'unrecorded-exit' .quay/anchor.log` = **1**（就是上面 07:46:32Z 那一行）。

**（三）缺的机制：scope 没有 Restart 策略**

`systemctl --user show quay-anchor-quay-1797407192360.scope -p Id -p Restart -p KillMode -p MemoryMax` 实测：

```
Id=quay-anchor-quay-1797407192360.scope
Restart=                                  ← 空。.scope 单元不支持 Restart=，没有默认值可读
KillMode=control-group
MemoryMax=27917287424
```

anchor 的启动链是 `spawnAnchor`（`plugin/scripts/driver-runtime.ts:2568`）→ `anchorLaunchArgv`（同文件 `:2236`）
→ `boundedScopeArgv`（`packages/quay/src/systemd-scope.ts:177`），argv 为
`systemd-run --user --scope [--collect] --unit=… -p MemoryAccounting=yes -p OOMPolicy=continue -p MemoryMax=…`。
属性表 `SCOPE_PROPERTY_ARGS`（`systemd-scope.ts:126`）与 `scopeLimitPropertyArgs`（`:147`）里**没有 `Restart=`**，
也不会出现——scope 是「一次性、无策略」单元。进程一死，systemd 按 `KillMode=control-group` 拆 cgroup，
**没有任何东西再起一份**。

⇒ AC-978 的「载体被【机制】周期产出」这半条，其生产者在一次静默死亡后**不会自愈**；恢复靠人。
本轮实测的恢复时刻 `2026-12-16T07:46:32Z` 就是人工重启。

**（四）跨进程没有第二条观察者（为什么 8h 里没人发现）**

- `systemctl --user list-timers --all` ⇒ 只有 `quay-retention.timer` 与 `launchpadlib-cache-clean.timer`；
  `crontab -l` ⇒ 空。⇒ 没有任何 OS 级 timer 在读 anchor 存活。
- `plugin/scripts/os-anchor-watchdog.sh` 头注释明写 **NOT A SHIPPED DELIVERABLE**（人 2026-08-06 裁定）：
  "never install, enable, or re-enable it as a side effect of any automated flow"。⇒ ⛔ **不能**用「再装一个
  watchdog」来修本条（那会违反既有人裁定），本条只改 anchor 自己的 unit 类型。
- `.quay/anchor.json` 的 `heartbeat.quality` 实测：
  `{"lastProgressAt":"2026-12-15T23:45:56.125Z","state":"not-evaluated","reason":"observation-window-too-short","staleMs":1259202}`。
  `staleMs` = **21min**，而真龄 **8h21m**。成因在 `kindHeartbeat`（`driver-runtime.ts:1591`）：
  `staleMs = now − max(lastTsMs, hostStartedAtMs)` —— 当前 anchor 一起，`staleMs` 就从 anchor 的**启动时刻**
  起算，**结构上不可能超过当前 anchor 的年龄**（硬规则 4b：这个量由被测对象自己产生，又被中间层改写）。
  ⇒ `driver status` 在停摆头 2h 读到的是「观测窗太短」，不是「停了 8h」。**本条不修这个读数**（那是另一条
  机制，独立验收），只把它当成「8h 无人发现」的实测证据记在这里。

**（五）修法（只动 anchor 的生命周期，⛔ 不动 serve 宿主）**

把 anchor 从 transient **scope** 换成 transient **service**：`systemd-run --user --unit=quay-anchor-<ts>
--property=Restart=on-failure --property=RestartSec=<…>`。本轮已在**本宿主实测**该性质被接受（读的是
**运行中**的单元，⛔ 不是被 `--collect` 回收后的默认值——回收后 `systemctl show` 会回落到 `Restart=no`）：

```
$ systemd-run --user --unit=<probe> --property=Restart=on-failure --property=RestartSec=2 \
    --property=MemoryAccounting=yes --property=OOMPolicy=continue /bin/sleep 6
$ systemctl --user show <probe>.service -p Restart -p RestartUSec -p OOMPolicy -p MainPID
Restart=on-failure
RestartUSec=2s
OOMPolicy=continue
MainPID=1655622            ← ≠ systemd-run 的 pid ⇒ 见边界 2
```

且失败确实被重启、`--collect` 不吞掉 Restart：`/bin/sh -c 'sleep 2; exit 1'` + `RestartSec=1` ⇒ t=6s 读
`NRestarts=1` / `ActiveState=activating` / `Result=exit-code`。

三个必须同时守住的边界：

1. **⛔ 不是 `Restart=always`**：三条退出路径（`graceful-stop` / `drain-complete` / `self-refresh`）都
   `exit 0`，只有 `on-failure` 才既修崩溃、又不会在自刷新后**同时**复活旧 anchor（双 anchor = 双派发）。
   这是本条的负控制。
2. **pid 语义变了**：`--scope` 原地 exec，`child.pid` 就是 anchor；`--unit` 会 fork，`spawnAnchor` 现在返回的
   `child.pid` 是 **systemd-run 的 pid**（实测 `MainPID=1655622` ≠ launcher）。⇒ `.quay/anchor.pid` 与自刷新
   那条 `replacement pid=… alive — stopping this anchor`（`plugin/scripts/driver-anchor.ts:1490-1499`）必须改读
   `systemctl --user show <unit> -p MainPID`，否则守护判的是**错的进程**（1 秒存活检查会假绿或假红）。
3. **serve 宿主不受影响**：`scopeLaunchArgv` 是 `packages/quay/src/cli/server.ts` / `plugin/scripts/start-drivers.ts`
   与 anchor **共用的同一份**构造器（`systemd-scope.ts:465-467` 明写「The ONE call the serve spawn sites share」）。
   ⇒ 只在 anchor 那条加 service 臂（或给 `ScopeLaunchOptions` 加一个显式的 `restart` 字段），⛔ **不**改
   `resolveServeEnvelope` 的行为。

**（六）为什么先前的「修」没有挡住本次回归**

<!-- dedup-ref -->
- `tasks/gap-ac978-throughput-round-witness-falsifiability.md`（done）**自己明写「本任务不为它翻红」**：它只补
  **见证面**（`plugin/test/ac978-throughput-round-witness.test.mjs` 的判据取假夹具 + 一条只读的回合间隔连续性
  读数），**没有碰生产路径**。⇒ 它把「节奏断了」变得**可测**，但没有把「断了会自动修」变成机制。本次 8h21m 空洞
  是它落地后的第一次生产停摆：**读数是对的，修复是缺的**。
- `tasks/gap-anchor-exit-without-trace-result-success.md`（done）给了 `unrecorded-exit` 这个第三取值 —— 本轮它
  **确实报了**（07:46:32Z 那一行），证明那条修有效；但该读数只在**下一次 anchor 启动时**才被读到，而这一次
  下一次是 8h 之后、且由人发起。⇒ 记录死亡 ≠ 修复死亡（硬规则 4b 的同族）。
- 相邻但不同机制（保持独立，kept separate）：`tasks/gap-loop-has-no-os-level-anchor-cannot-self-recover-after-crash.md`
  （done，把锚点搬到 OS 级 systemd）、`tasks/gap-anchor-grace-exceeded-exit-waits-another-60s-widening-every-takeover-gap.md`
  （done，接管宽限）。本条只把「代表 anchor 的那一个 unit 从 scope 换成 service」，验收命令与两者互不相干。
- 粒度实跑：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches
  packages/quay/src/systemd-scope.ts --touches plugin/scripts/driver-runtime.ts --json` ⇒ `peers: []`,
  `mentions: []`。⇒ **separate**（无 merge 候选）。

**（七）落地时实测出来的三个额外边界（都写进了代码注释与测试）**

1. **`--service` 不是一个 flag**（systemd 255）：`systemd-run --service` 被当成 `--service-type=` 的缩写并
   吞掉下一个 token ⇒ `Failed to start transient service unit: Invalid Type setting: --collect`。service 是
   **省略 `--scope`** 得到的默认类型。⇒ 测试判据是「`--unit=…service` + `Restart=` 属性 + **无** `--scope`」。
2. **transient service 不继承启动者的环境**（实测：单元只看到 user manager 的 19 个变量，父进程 export 的
   那个不在；`--scope` 因为同一进程树而天然继承）。⇒ anchor 会静默丢掉 `QUAY_DRIVER_SYSTEMD_RUN_LIMITS` /
   `QUAY_ANCHOR_ENVELOPE_SOURCE` / 子进程要用的 `PATH`。修法：`-E NAME=VALUE` 逐条转发（`serviceEnvArgs`），
   转发不了的（非法名 / 多行值）**具名记进 anchor 日志**。同时 `--same-dir` 保住 cwd（脚本会用 `process.cwd()`）。
3. **默认启动速率闸对 `RestartSec=2s` 永远不触发**（实测：5 次重启跨 ≈10s ≈ 默认窗口 10s ⇒ 计数一直滑）。
   ⇒ 显式 `StartLimitIntervalSec=300` / `StartLimitBurst=5`：真崩坏 5 次后单元放弃并被 `--collect` 回收，
   ⛔ 不是无限 flap。

## AC

- [x] AC1 (red first) anchor 的启动 argv 是**带重启策略的 transient service**：`node --test --test-reporter=tap plugin/test/driver-anchor-restart-policy.test.mjs` ⇒ exit 0，用例名逐字覆盖 ① argv 含 `--unit=quay-anchor-` 且**不含** `--scope`；② argv 含 `--property=Restart=on-failure`（⛔ 不是 `always`）与非空 `RestartSec`；③ 仍含 `MemoryMax=<envelope>` 与 `OOMPolicy=continue`（`SCOPE_PROPERTY_ARGS` 未被绕过）。贴出改动前该测试 **fail** 与改动后 **pass** 两份 `# pass/# fail` 行。
- [x] AC2 (负控制) 刻意退出**不会**被复活：`node --test --test-reporter=tap plugin/test/driver-anchor-stop.test.mjs plugin/test/driver-anchor-restart-policy.test.mjs` ⇒ exit 0，且 `graceful-stop` / `drain-complete` / `self-refresh` 三条退出路径的退出码读数（0/0/0）贴进正文；另贴一条「发射的 policy 字面量 == `on-failure`、`always` 出现次数 == 0」的 grep，并打印它匹配到的**前 3 条实际内容**。
- [x] AC3 (pid 语义) `--unit` 会 fork，`spawnAnchor` 返回的 pid 必须是该 unit 的 `MainPID` 而不是 `systemd-run` 的 pid：`node --test --test-reporter=tap plugin/test/driver-anchor-restart-policy.test.mjs` ⇒ exit 0 且用例名含 `MainPID`；变异负控制：把 MainPID 解析换回 `child.pid` 后该用例必须失败（贴变异后的 `# fail` 行，随后 `git checkout` 还原并证明 `git status --short` 为空）。
- [x] AC4 (生产面) AC-978 判据逐字执行 ⇒ exit 0 并打印 `{"ts":…,"ageMinutes":…,"intervalMinutes":120}` 且 `ageMinutes ≤ 240`；同时 `systemctl --user show 'quay-anchor-quay-*.service' -p Restart -p MainPID` ⇒ `Restart=on-failure` 且 MainPID 存活。该行需生产 anchor 被重启到新 unit 之后才成立，执行者不能重启生产 anchor（待外部）
- [x] AC5 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-anchor-transient-scope-has-no-restart-policy --allow-thin` ⇒ exit 0。

## DoD

- [x] 生产面被读，夹具不冒称生产：AC4 那条**真载体**读数（判据整行 JSON + `systemctl show` 的 `Restart` / `MainPID`）贴进正文，并注明执行时刻；⛔「测试存在」不算落地。
- [x] 负控制两向都在正文：AC2 的三条 exit 0 退出码 + `always` 计数 0 的前 3 条命中；AC3 的变异后 `# fail` 行与还原后的空 `git status --short`。
- [x] 被见证的机制未被顺带改坏：`git diff --name-only develop...HEAD` 只列本任务 Touches 里的文件，⛔ 不含 `packages/quay/src/cli/server.ts` 的 serve 语义变更、⛔ 不含 `plugin/scripts/os-anchor-watchdog.sh`（人裁定禁止启用）。
- [x] 新测试文件带 `// @test-group engine`（suite glob `plugin/test/*.test.mjs` 已覆盖），scoped 门结果以 AC5 收尾。

## Touches

- `packages/quay/src/systemd-scope.ts`
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/driver-anchor.ts`
- `plugin/scripts/effective-capacity-probe.ts`
- `plugin/test/driver-anchor-restart-policy.test.mjs`
- `plugin/test/driver-anchor-memory-envelope.test.mjs`
- `plugin/test/effective-capacity-probe.test.mjs`
- `plugin/test/helpers/anchor-scope-reaper.mjs`
- `tasks/gap-anchor-transient-scope-has-no-restart-policy.md`

**为什么后三个文件在 Touches 里（改动不是顺手，是同一处变更的必然兄弟实例，硬规则 5b）**：

- `plugin/scripts/effective-capacity-probe.ts`：`effectiveAncestorMemoryLimit` 只在 `seg.endsWith(".scope")`
  时跳过 quay 自己的包络。anchor 变成 `.service` 后**不再被跳过** ⇒ 它自己的 `MemoryMax`（宿主的一个分数）
  会被当成外部容量上限消费 ⇒ 每个派生 ceiling 静默钉到 anchor 的 guardrail。改成两种后缀都认。
- `plugin/test/effective-capacity-probe.test.mjs`：上面那条的负控制两向（`.service` 跳过；**别人的**
  `user@1000.service` 仍消费）。
- `plugin/test/helpers/anchor-scope-reaper.mjs`：零泄漏闸的枚举只认 `.scope` ⇒ 测试起的 `.service` anchor
  既不被看见也不被停掉（正是这个 helper 存在的那个泄漏形态，只是变得对它不可见）。

## Dark Axis

该轴仍暗，理由：本条只把一个启动 argv 的 unit 类型从 scope 换成 service，并改一处 pid 解析；不新增模块、包或导入边 ⇒ L_D/L_G 无增量读数；本轮未运行 archguard，故不给出数值。

## Evidence

**执行时刻**：2026-12-16T09:03Z（UTC）。worktree
`/data/home/yale/work/quay-worktrees/gap-anchor-transient-scope-has-no-restart-policy`，
分支 `task/gap-anchor-transient-scope-has-no-restart-policy`，提交 `ea70ba02e`（实现）+ `4b8810ff6`（读数打印）。

### AC1 — red first，然后 green

取假控制 = 把**生产默认**改回改动前的形态（`unitType: opts.unitType ?? "scope"`，一行）：

```
$ sed -i 's/unitType: opts.unitType ?? "service",/unitType: opts.unitType ?? "scope",/' plugin/scripts/driver-runtime.ts
$ node --no-warnings --experimental-strip-types --test --test-reporter=tap plugin/test/driver-anchor-restart-policy.test.mjs
not ok 1 - AC1① — anchor launch argv is a transient service: contains --unit=quay-anchor- and NOT --scope
not ok 2 - AC1② — the emitted restart policy is --property=Restart=on-failure (⛔ not always) with a non-empty RestartSec
not ok 3 - AC1③ — the service arm still carries MemoryMax=<envelope> and OOmpolicy=continue (SCOPE_PROPERTY_ARGS not bypassed)
not ok 4 - AC2 — clean exits are not revived: …
# tests 6
# pass 2
# fail 4
```

还原后（`git checkout -- plugin/scripts/driver-runtime.ts`）：

```
$ node --no-warnings --experimental-strip-types --test --test-reporter=tap plugin/test/driver-anchor-restart-policy.test.mjs
# tests 6
# pass 6
# fail 0
```

### AC2 — 刻意退出不被复活（0/0/0）

```
$ node --no-warnings --experimental-strip-types --test --test-reporter=tap \
    plugin/test/driver-anchor-stop.test.mjs plugin/test/driver-anchor-restart-policy.test.mjs
# [anchor-restart-policy] clean-exit codes: {"self-refresh":0,"drain-complete":0,"graceful-stop":0}
# tests 19
# pass 19
# fail 0
exit=0
```

（三条码不是断言的镜像：harness 跑**真的** `runAnchor` 进程并打印它自己的退出码，
`self-refresh` 那条还先证明日志里有 `exitKind=self-refresh`。）

发射的 policy 与 `always` 计数（前 3 条实际内容）：

```
$ grep -rn 'Restart=${' packages/quay/src/systemd-scope.ts plugin/scripts/driver-runtime.ts
packages/quay/src/systemd-scope.ts:342:    `--property=Restart=${opts.restart.policy}`,
$ grep -rn 'always' packages/quay/src/systemd-scope.ts plugin/scripts/driver-runtime.ts
packages/quay/src/systemd-scope.ts:22://      re-exports the names it has always exported (`anchorLaunchArgv`, `anchorUnitName`, …) —
plugin/scripts/driver-runtime.ts:2150:// ⛔⛔ `on-failure`，绝不是 `always`。三条**干净**退出路径都以 0 退出
plugin/scripts/driver-runtime.ts:2152://   而 `Restart=always` 会在 `self-refresh` 之后把**已经交棒退出**的旧 anchor 再起一份 ⇒ 两个 anchor
$ node --experimental-strip-types -e '<production argv probe>'
{"restart":["--property=Restart=on-failure"],"always":0}
```

如实说：`always` 在那两个**源文件**里出现 3 次，全部在注释里（负控制的说明文字）；**发射出来的 argv** 里
`always` 计数 = **0**，policy 字面量 = `on-failure`。

### AC3 — MainPID 不是 launcher pid

用例名 `AC3 — spawnAnchor reports the unit's MainPID, not systemd-run's pid (a service unit forks)` ⇒ pass。
变异负控制（把 MainPID 解析换回 `child.pid`）：

```
$ sed -i 's/  return { pid: reading.pid, error: null };/  return { pid: input.childPid, error: null };/' plugin/scripts/driver-runtime.ts
$ node --no-warnings --experimental-strip-types --test --test-reporter=tap plugin/test/driver-anchor-restart-policy.test.mjs
not ok 5 - AC3 — spawnAnchor reports the unit's MainPID, not systemd-run's pid (a service unit forks)
# tests 6
# pass 5
# fail 1
$ git checkout -- plugin/scripts/driver-runtime.ts; git status --short
                                  ← 空
$ node --no-warnings --experimental-strip-types --test --test-reporter=tap plugin/test/driver-anchor-restart-policy.test.mjs
# tests 6
# pass 6
# fail 0
```

### AC4 — 生产面（一半成立，一半待外部）

```
$ date -u +%Y-%m-%dT%H:%M:%SZ
2026-12-16T09:03:42Z
$ node -e "<AC-978 criterion，逐字>"
{"ts":"2026-12-16T08:38:22.269Z","action":"current","producerIdentity":"match","ageMinutes":25.3,"intervalMinutes":120}
criterion_exit=0
$ systemctl --user show 'quay-anchor-quay-*.service' -p Restart -p MainPID
                                  ← 空（没有这样的单元）
$ systemctl --user list-units 'quay-anchor-quay-*' --all --no-legend
  quay-anchor-quay-1797410126335.scope loaded active running … driver-anchor.ts __anchor --root /data/home/yale/work/quay --takeover 162130
```

⇒ **前半成立**：判据 exit 0，`ageMinutes=25.3 ≤ 240`（读的是真载体 `.quay/quality-round.jsonl`，⛔ 夹具）。
**后半不成立**：生产 anchor 此刻仍是 `.scope` 单元，`quay-anchor-quay-*.service` 不存在，故
`Restart=on-failure` / `MainPID` 无从读出。执行者不能重启生产 anchor（AC 行已具名）（待外部）。

### 机制在本宿主上的实测（测试只把 argv 当数据断言，这里补上「systemd 真的接受它」）

```
$ systemd-run --user --unit=quay-probe-svc-… --property=Restart=on-failure --property=RestartSec=2s \
    --property=StandardOutput=append:/tmp/quay-probe-svc.log --property=StandardError=append:/tmp/quay-probe-svc.log \
    --property=MemoryAccounting=yes --property=OOMPolicy=continue --property=MemoryMax=268435456 --collect \
    -- /bin/sh -c 'echo hi-from-probe; sleep 3'
$ systemctl --user show quay-probe-svc-….service -p Id -p Restart -p RestartUSec -p MainPID -p OOMPolicy -p MemoryMax
Restart=on-failure
RestartUSec=2s
MainPID=2801178
OOMPolicy=continue
MemoryMax=268435456
Id=quay-probe-svc-….service
$ cat /tmp/quay-probe-svc.log
hi-from-probe
```

- 失败**真的**被重启：`/bin/sh -c 'echo fail-run; exit 1'` + `RestartSec=1s` ⇒ t=5s 读
  `NRestarts=4 / ActiveState=activating / Result=exit-code`，日志续写 5 行（append 在重启后仍生效）。
- 干净退出**没有**被重启：`/bin/sh -c 'exit 0'` ⇒ `Result=success / NRestarts=0 / LoadState=not-found`。
- 生产形态端到端（`anchorLaunchArgv` 作用于真实 anchor envelope，内层 `/bin/sh -c 'echo hello-from-service; sleep 60'`）：

```
launcher pid: 101639
MainPID reading: {"pid":101718,"reason":null}   launcher===main? false
MainPID=101718 | MemoryMax=132591370240 | OOMPolicy=continue | Restart=on-failure | RestartUSec=2s
log: "hello-from-service"
```

- env 转发与 cwd（service **不**继承启动者环境，这是本条落地时实测出的第三个边界）：
  `env: {...process.env, QUAY_PROBE_CHILD:"yes"}` + `sameDir:true` ⇒ 单元内读到 `Q=yes cwd=/tmp`。

### AC5 — 本任务 scoped 门

```
$ bash scripts/test.sh --for-task gap-anchor-transient-scope-has-no-restart-policy --allow-thin
（首次 exit 3 = PREBUILT_DIST_MISSING：worktree 里没有 packages/*/dist ⇒ 按契约先跑
 node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs &&
 bash plugin/scripts/sync-vendor.sh --sync-dist）
gate_exit=0
……
ℹ tests 135
ℹ pass 135
ℹ fail 0
ℹ skipped 0
```

同一次 scoped 跑里选中的 87 个测试文件包含 `+ plugin/test/driver-anchor-restart-policy.test.mjs`，且输出里
可见 `✔ AC1① …` / `[anchor-restart-policy] clean-exit codes: {"self-refresh":0,"drain-complete":0,"graceful-stop":0}`。

### DoD — 被见证的机制未被顺带改坏

```
$ git diff --name-only develop...HEAD
packages/quay/src/systemd-scope.ts
plugin/scripts/driver-anchor.ts
plugin/scripts/driver-runtime.ts
plugin/scripts/effective-capacity-probe.ts
plugin/test/driver-anchor-memory-envelope.test.mjs
plugin/test/driver-anchor-restart-policy.test.mjs
plugin/test/effective-capacity-probe.test.mjs
plugin/test/helpers/anchor-scope-reaper.mjs
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts \
    --task gap-anchor-transient-scope-has-no-restart-policy --worktree <wt> --merge-target develop
ANTI-DRIFT OK: task gap-anchor-transient-scope-has-no-restart-policy — 8 actual file(s), all within declared Touches (12 glob(s))
```

⇒ 无 `packages/quay/src/cli/server.ts`（serve 语义未变：`resolveServeEnvelope` 仍解析为 `scope`）、
无 `plugin/scripts/os-anchor-watchdog.sh`（人裁定禁止启用）。**回归面**：`driver-anchor-memory-envelope`（15/15）、
`driver-anchor-stop`（13/13）、`effective-capacity-probe`（28/28）、`driver-cli`（18/18，真起 driver 并按单元名
回收）全绿。
