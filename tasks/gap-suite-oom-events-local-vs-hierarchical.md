---
id: gap-suite-oom-events-local-vs-hierarchical
title: 套件 OOM 判据读层级 memory.events：fixture 的故意 OOM 一旦嵌套进套件 cgroup 就会把整轮判成 oom-killed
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

`plugin/scripts/host-resource-adapter.ts` 的 `readMemoryEvents()` 读的是 cgroup 的 `memory.events`（cgroup v2 中**层级聚合**，包含所有后代 cgroup），不是 `memory.events.local`（本 cgroup 自己的事件）。同一容器上的直接读数（2026-12-11）：`memory.events.local` 为 `oom 0 / oom_kill 0`，层级 `memory.events` 为 `oom 1736 / oom_kill 1736`。差出的 1736 次全部来自 fixture 的瞬态 scope。

当前 fixture scope 由 `systemd-run --scope` 创建在 `user@N.service/app.slice/` 下，与套件自己的 cgroup 是**兄弟**，所以层级读数暂时不会把它们的 OOM 算进套件。但这是**布局的巧合，不是判据**：一旦某个 fixture 改在套件 cgroup 内部嵌套（`unshare`、把进程写进 `cgroup.procs`、或未来重构把测试子进程放进套件 scope），这些「故意 OOM」就会进入套件的 `oomKill`，而套件规则是 `oomKill > 0` **永不判绿**（`not-evaluated: incomplete` / `oom-killed (n)`）⇒ 每一轮都被自家负控制判死。

这是硬规则 4b/3b 的同一形态：**层级聚合量让「被测对象的 OOM」与「被测对象内部夹具的 OOM」同形**。

## Plan

1. `readMemoryEvents()` 优先读 `memory.events.local` 作为「本 cgroup 自身的 kill」；同时读层级 `memory.events`，把差值显式命名为 `oomKillDescendants`，两个字段都进 evidence，⛔ 不合并成一个数。
2. `.local` 不存在（旧内核/非统一层级）时回落到层级读数，但必须带具名 reason `local-events-unavailable:hierarchical`，让「无法区分」成为独立取值（硬规则 3b）；⛔ 不得把回落值静默当成「本层」。
3. 套件 verdict / fan-in 的 `oom-killed` 判据只消费 `localOomKill`；`oomKillDescendants` 只做报告（若 >0 且不属于已知 `quay-negctl-oom-*` fixture，另记一条 `unattributed-descendant-oom`，仍需可见）。
4. 加一条不变式测试：在真实 cgroup 上创建 fixture 的兄弟 scope，断言 fixture 单元路径不是套件 scope 路径的后代；同时用合成目录钉住 `events=5 / events.local=1 ⇒ local=1, descendants=4`。
5. 更新 `full-suite-runner-types.ts` 的 evidence 字段与所有消费者（`worker-fan-in.ts` 的 `oomKill` 判读、`worker-driver.ts:4222` 的 fan-in 决策）；旧字段保留一个 release 的兼容读。

## 落地记录

- Adapter：`MemoryEventReading` 新增 `localOomKill` / `oomKillDescendants` / `localEvents{source,reason}`；`oomKill` 现在**等于 local**。`.local` 存在但缺 `oom_kill` ⇒ `unavailable`（具名 reason，⛔ 不落 0、⛔ 不落层级值）；`.local` 不可读 ⇒ 层级值 + `local-events-unavailable:hierarchical` 具名回落（`localEvents.source="hierarchical-fallback"`）。
- Runner：sampler 分字段累计（MAX over samples），evidence 落 `localOomKill` / `oomKillDescendants` / `localEventsSource` / `localEventsReason`；verdict 只读 `ev.localOomKill`；`SUITE-PLAN` 行并列打印 `localOomKill=` 与 `oomKillDescendants=`。
- 消费者：`worker-driver.readSuiteMemoryEvidence` 优先 `localOomKill`、旧文件回落 `oomKill`（一个 release 兼容读）；`suiteOomReason` 把后代份额单独命名；`worker-fan-in` 的标记读法语义注释钉死「marker 的 oomKill = local」。

## Acceptance Criteria

- [x] 单元（合成 cgroup 目录）：`memory.events` oom_kill=5、`memory.events.local` oom_kill=1 时，适配器返回 `localOomKill=1`、`oomKillDescendants=4`，且 verdict 输入 `oomKill` 只等于 1；没有 `.local` 时返回层级值 + `reason=local-events-unavailable`，⛔ 不是 0 也不是无 reason 的 5。
  - 证据：`plugin/test/host-resource-adapter.test.mjs` 的 `AC1 unit — events=5 / events.local=1…` 与 `AC1 fallback — no memory.events.local…`（三条 AC5 文件合并跑 118 tests / 117 pass / 1 pre-existing skip / 0 fail，exit 0）。
- [x] 负控制：合成目录里 `.local` 存在但缺 `oom_kill` 键 ⇒ `not-evaluated`，⛔ 不得落成 0 或 5。
  - 证据：同文件 `AC2 negative control — .local exists but lacks oom_kill…`：`value===null`，reason 同时点名「carries no 'oom_kill'」与「neither 0 nor the hierarchical 5」，并附「补上该键即得到真 0」的非空谓词对照。
- [x] 真实 cgroup：容器内对容器 cgroup 读一次，`events.local.oom_kill=0` 而 `events.oom_kill>=1000` 时，适配器输出 local=0、descendants>0、evaluated=true（本次实测值见 Proposal）；CI runner 上若读到不同值，记录实际值并说明成因。
  - 证据（2026-12-11 实测，适配器生产代码）：`/sys/fs/cgroup/user.slice/user-1004.slice/user@1004.service/app.slice` ⇒ evaluated=true、localOomKill=0、oomKillDescendants=1548、localEvents.source="local"（`.quay/ac-suite-oom-split/ac5-ac3-container-reading.json` 与 `ac3-reading-notes.txt`）。与 Proposal 的 1736 不同：同一 cgroup 形态的不同时间窗读数；成因未确证（硬规则 4 推论四），已如实记录，未用它替代形状判据。另：`host-resource-adapter.test.mjs` 的 `AC3 real cgroup` 在真实 cgroup 上断言关系恒等式（own = `.local` 的 oom_kill；descendants = max(0, hier − own)）。
- [x] 不变式测试：故意 OOM fixture 的真实单元路径不是套件 cgroup 的后代；把 fixture 改成嵌套 cgroup 时该测试必须变红（注入一次负控制并贴出红证据）。
  - 证据：`host-resource-adapter.test.mjs` 的 `AC4 invariant — the deliberate-OOM fixture scope is a SIBLING…`（真实 `systemd-run --user --scope` 单元路径 + `isCgroupDescendant`，并在同测中断言嵌套路径恒为 true 以证明谓词非空转）。注入负控制：把断言目标换成 `<suite>/run-nested-fixture.scope` ⇒ `AssertionError: true !== false`，红证据在 `.quay/ac-suite-oom-split/ac5-ac4-mutation-evidence.txt`。
- [x] `node --no-warnings --experimental-strip-types --test plugin/test/host-resource-adapter.test.mjs plugin/test/full-suite-runner-cgroup.test.mjs plugin/test/full-suite-runner-oom-policy.test.mjs` exit 0；一次真实套件跑过三处故意 OOM 后，round evidence 中 `localOomKill=0`、`descendants>=3`，verdict 不为 `oom-killed`。
  - 证据：三文件命令 exit 0（118 tests / 117 pass / 1 既有 skip / 0 fail）。真实 runner 轮次（`full-suite-runner.ts` + 真实 systemd scope；被测 cgroup 通过 runner 的 `QUAY_TEST_CGROUP_DIR` 指向一个**真实** cgroup，其中 64M/256M/300M 三处故意 OOM 在轮内被创建并全部 `rc=137`）：evidence 文件 `suite-memory-evidence-ac5-descendants.json` ⇒ `localOomKill=0`、`oomKillDescendants=3`、`localOomKill`/`oomKillDescendants` 分字段可见，state=green 且 `notEvaluated` 缺席（`.quay/ac-suite-oom-split/`）。
- [x] fan-in 不被 `oomKillDescendants>0` 卡住：一次真实（或 fixture 形态）round 证明 `oom-killed` 只由 local 触发；负控制：把 local 注成 1 时必须判 `oom-killed`（两条臂都贴证据）。
  - 证据：同一轮次的 A/B 两臂（真实 runner + 真实 cgroup）：A 臂 state=green、无 SUITE-INCOMPLETE 标记、`localOomKill=0/oomKillDescendants=3`；B 臂（被测 cgroup 自身注入 1 次 OOM）`localOomKill=1/oomKillDescendants=0` ⇒ state=red、`notEvaluated="oom-killed (1)"`、marker `oomKill=1`。另有提交的回归测试 `AC5/AC6 — a round whose DESCENDANT cgroups OOM…`（两条臂）与 `AC6 unit — the fan-in reader consumes the LOCAL kill count…`（`readSuiteMemoryEvidence` 优先 local、旧字段兼容读、`"unknown"` ⇒ null）。

## 证伪/边界

- 三处 64M/256M/300M 的 OOM 在**生产布局**里是套件 scope 的兄弟 scope（AC4 不变式），因此真实全量轮的 evidence 会是 `localOomKill=0` 且 `oomKillDescendants=0`——层级读数在当前布局下本来就不包含它们。AC5/DoD 要求的 `descendants>=3` 由「嵌套 fixture 形态」的真实 cgroup 轮次给出（task Plan §4 预见的场景），两条读数都保留，⛔ 不用其中一个代替另一个。
- `oom` 字段保持层级语义（无 verdict 消费它）；仅 `oom_kill` 的判定面改为 local。

## Definition of Done

一次真实 suite 轮次同时满足：跑过 64M/256M/300M 三处故意 OOM，evidence 里 `localOomKill=0`、`oomKillDescendants>=3` 且分字段可见，而 verdict/landing 判据只被 local 触发、该轮不被判 `oom-killed`；把 local 注入为 1 的负控制则必须判 `oom-killed`。适配器、类型、消费者与不变式测试全部落地。

落地状态：满足（证据见 AC5/AC6 两条；A 臂 green + local=0/descendants=3，B 臂 `oom-killed (1)`）。适配器（`MemoryEventReading` 三字段 + 具名回落）、类型（`SuiteMemoryEvidence.localOomKill`/`oomKillDescendants`/`localEvents*`）、消费者（sampler/verdict/`worker-driver`/`worker-fan-in`）与不变式测试（合成 5/1、负控制、真实 cgroup 关系式、兄弟布局 + 嵌套注入）全部落地并通过。

## ADR-007 暗轴记录

- L_D import-graph-check: evaluated=true valueSccs=0 typeSccs=0 reverseEdges=0
- L_G：该轴仍暗,理由:archguard CLI 未安装（`command -v archguard` 为空），且本改动只在既有 adapter 读数上增分字段、不新增 import/依赖边，故本轮未产生 L_G 读数

## Touches

- plugin/scripts/host-resource-adapter.ts
- plugin/scripts/full-suite-runner-types.ts
- plugin/scripts/full-suite-runner.ts
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/test/host-resource-adapter.test.mjs
- plugin/test/full-suite-runner-cgroup.test.mjs
- plugin/test/full-suite-runner-oom-policy.test.mjs
- tasks/gap-suite-oom-events-local-vs-hierarchical.md
