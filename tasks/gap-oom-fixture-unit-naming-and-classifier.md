---
id: gap-oom-fixture-unit-naming-and-classifier
title: 故意 OOM 的负控制 scope 全用自动名，内核日志里预期控制与真事故同形 ⇒ 无法分类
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

**实测（2026-12-11，宿主 VM-16-5-ubuntu 的 `journalctl -k` + 容器 cgroup）**：7 天内核 OOM kill 约 2730 次，其中容器 `gh-runner-quay` 内 1705 次、宿主 yale 用户会话约 1025 次。容器 cgroup 自身 `memory.max=64 GiB`、`memory.peak=10.31 GiB`、`memory.events.local` 的 `oom=0 / oom_kill=0`；层级 `memory.events` 却有 `oom_kill=1736` —— 全部 OOM 都发生在**后代瞬态 scope** 里。

按内核打印的 limit 归类，几乎全部是精确的三个测试夹具值：

| limit | 7 天次数 | 来源（逐个定位） |
|---|---|---|
| 300 MB | 1337 | `plugin/test/full-suite-runner-oom-policy.test.mjs` AC5 负控制 + AC2「REAL 300M suite scope」 |
| 64 MB | ~907 | `plugin/test/full-suite-runner-cgroup.test.mjs` AC2/AC3「64 MB scope 杀死 320 MB python3 hog」+ sibling probe |
| 256 MB | 479 | `plugin/test/driver-anchor-memory-envelope.test.mjs:176` AC4 真 cgroup 负控制（`quay-anchor-negctl-*`） |
| 400 MB | 2 | 旧版 `quay-build-*.service` 构建 scope 杀死 esbuild（12-06；12-08 后 0 次） |
| 8 GB | 1 | 真实失控：`claudecodeui-session-*` 内 python3 7.45 GB RSS |

前三个是**故意的证伪控制**——测试自己断言「限额必须杀死进程」，CI 日志同时打印 `✔ AC2/AC3: a 64 MB scope kills a touched-page 320 MB allocation` 等。但它们与真事故在 `journalctl -k` 里**形状完全相同**：scope 是自动名 `run-uXXXX.scope` / `run-rXXXX.scope`，没有单元名前缀、没有标记、没有预期条数。结果是约 390 次/日的噪音把 1 次真实的 8 GB 失控和 2 次 esbuild 构建被杀埋掉——本次调查必须先反推 cgroup 路径与 limit 才能区分。这正是硬规则 3b 在日志平面的实例：「预期控制」与「真事故」共用一个取值。

## Plan

1. 给三处故意 OOM 的 fixture 加具名单元（保留既有 `--collect` 与 `OOMPolicy=continue`）：
   - `plugin/test/full-suite-runner-cgroup.test.mjs`（64 MB）：`--unit=quay-negctl-oom-cgroup-<ts>-<i>`
   - `plugin/test/full-suite-runner-oom-policy.test.mjs`（300 MB）：`--unit=quay-negctl-oom-policy-<ts>`
   - `plugin/test/driver-anchor-memory-envelope.test.mjs`（256 MB）：把现有 `quay-anchor-negctl-<ts>` 统一为 `quay-negctl-oom-anchor-<ts>`（或保留原名但加入同一前缀集合）。
   所有故意 OOM 的单元名以 `quay-negctl-oom-` 开头，且测试断言真实创建的单元名真的带上了它。
2. 新增 `plugin/scripts/oom-classify.ts`：读 `journalctl -k` 文本（`--input <file>` 或 stdin；`--since <ts>` 直连 journal），逐条解析 `oom_memcg=…,task=…,pid=…` 与 `memory: usage … limit …`，输出 JSONL：`{ts, scopePath, unitName, limitBytes, task, uid, verdict, reason}`。
   - `oom_memcg` 末段匹配 `^quay-negctl-oom-` ⇒ `expected-control`
   - 其余可解析事件 ⇒ `incident`
   - 读不懂/缺字段 ⇒ `not-evaluated` + 具名 reason（⛔ 不得与 incident 同形，硬规则 3b）
   加 `--summary` 输出 `{expectedControl, incident, notEvaluated}` 与退出码（incident>0 ⇒ exit 1）。
3. 每个 fixture 每次 spawn 故意 OOM 前打印一行机器可读标记 `[quay-oom-fixture] unit=<name> limit=<v> expect=oom_kill`，并在测试结束断言「本文件产生的标记条数 == 预期条数」；新增 `plugin/test/oom-classify.test.mjs` 覆盖三条取值与负控制（自动名 ⇒ incident；具名 ⇒ expected-control；坏行 ⇒ not-evaluated）。
4. 声明新脚本进 `plugin/capability-catalog-declarations.json`（catalog 的 unclassified 计数必须回到 0）。
5. 在任务 Evidence 记录一次真实窗口读数：跑三处 fixture 后，对同一时间窗运行分类器，`expectedControl == N`、`incident == 0`，并把 N 写进文档（每次套件预期 OOM 次数）。

## Implementation notes（实现相对 Plan 的偏离，均记录理由）

1. **`--summary` 多一个键 `outOfWindow`**（Plan 只列了三个键）。理由：内核日志是**全宿主共享**的（本窗口内实测同一 38 分钟里有 6 条别的项目/容器的 OOM），窗口必须能按 cgroup 子树绑定；被窗口排除的事件**计数**而不静默丢弃（硬规则 3b 的「不丢证据」半边）。新增 `--cgroup-prefix <substr>` 就是那个窗口。
2. **runner 自己的 suite scope 也要命名**（Plan 只点名三处 fixture 的 spawn argv，但 oom-policy AC2 的 300M OOM 发生在 runner 子进程**内部**创建的 scope 里，测试侧没有 argv 可改）。做法：`plugin/scripts/host-resource-adapter.ts` 新增测试 seam `QUAY_TEST_SYSTEMD_RUN_UNIT`（与既有 `QUAY_TEST_SYSTEMD_RUN_LIMITS` 同族），在**唯一**的 argv builder `launchArgv` 里读取；未设时行为逐字节不变（有单测钉住「只有 unit token 变了」）。⛔ 没有给 adapter 接口加 unit 参数（接口刻意不命名 unit）。
3. **日志读不到时 exit 3**（Plan 只规定 incident>0 ⇒ exit 1）。`--since` 直连 journal 且本用户看不到内核消息时输出 `{evaluated:false, reason:"journal-invisible-to-user: …"}` 并 exit 3 —— 「读不到」必须有独立取值，⛔ 不能报成「0 次 OOM」（硬规则 3b）。
4. **登记文件路径更正**：Plan/初版 Touches 写的 `plugin/capability-catalog-declarations.json` 实际位于 `plugin/scripts/capability-catalog-declarations.json` —— `select-static-checks-for-touches.ts` 按**真实**路径做集合比对；且 Touches 条目必须是**裸路径**（`normalizeTouchEntry` 只剥尾部 ASCII `(...)` 标注，行内 em-dash 说明会让整行不再是路径）。

## Acceptance Criteria

- [x] `node --no-warnings --experimental-strip-types --test plugin/test/oom-classify.test.mjs` exit 0；三条取值各有正臂与负控制：自动名 OOM 行 ⇒ `incident`，`quay-negctl-oom-*` 行 ⇒ `expected-control`，缺 `oom_memcg`/缺 limit 的行 ⇒ `not-evaluated`（⛔ 不是 `incident`，也⛔ 不是 `expected-control`）。实读：exit 0，16/16 pass；额外两条负控制——前缀只出现在 `task=` 里（`oom_memcg` 仍是自动名）⇒ 仍 `incident`（位置判定，硬规则 2）；前一份报告的 limit 绝不附着到后一份 ⇒ 后者 `not-evaluated`。
- [x] 三处 fixture 的**故意 OOM spawn 点**全部带 `--unit=quay-negctl-oom-…`。定位仪器（先用它找点，再逐条归类）：`grep -n "MemoryMax=64M\|MemoryMax=256M\|MemoryMax=300M" plugin/test/full-suite-runner-cgroup.test.mjs plugin/test/full-suite-runner-oom-policy.test.mjs plugin/test/driver-anchor-memory-envelope.test.mjs` ⇒ **7 处命中**（条数与原文见 Evidence）：其中 **3 处是故意 OOM 的 spawn 点**（driver-anchor:198 / oom-policy:370 / cgroup:1225），每一个都由同文件收尾测试对**真实 spawn 的 argv 或真实传入的 env** 断言带 `--unit=<unit>` 且 `<unit>` 以 `quay-negctl-oom-` 开头（⛔ 不是「文件里出现了这个字面量」——那条在纯 parser 断言上只能靠伪造满足）；3 处是**纯 parser / argv-builder 断言**（cgroup:1011/1020/1026，无 spawn）；1 处是**非 OOM** 的 sibling 探针（driver-anchor:525：单元名必须保持 `quay-anchor-` 前缀才能被 `listSharedHostScopes` 枚举，且它 sleep 30s、从不越 64M，不产生任何 OOM）。三个 spawn 点的命名另由真实内核日志独立证实（见 AC3/AC4）。
- [x] 真实套件窗口读数：同一时间窗内跑上述三个测试文件（或一次 `scripts/test.sh`），分类器 `--summary` 输出 `expectedControl >= 3`、`incident == 0`、`notEvaluated` 为独立取值；窗口起止与逐条记录存入 `.quay/` 之外的 Evidence 目录并在任务里引用。实读：窗口 2026-12-11 12:34:23→12:36:13（宿主本地时间）⇒ `{"expectedControl":5,"incident":0,"notEvaluated":0,"outOfWindow":6}`，exit 0。
- [x] `[quay-oom-fixture]` 标记在真实测试日志里出现，且条数与分类器在该窗口数到的 expected-control 相等（标记与内核读数互证，而不是自证）。实读：5 条标记 vs 内核 `expectedControl=5`。
- [x] `bash plugin/scripts/capability-catalog.sh` 的 unclassified 计数为 0（新脚本已声明），退出码 0。实读：`summary: 453 scripts | 453 declared | 0 unclassified | 446 ship`，exit 0。

## Definition of Done

一次真实的 suite 窗口（容器内或宿主 dev loop 均可）结束后，对**该窗口的真实内核日志**运行 `oom-classify.ts`：所有故意 OOM 都归为 `expected-control` 并带 `quay-negctl-oom-*` 单元名，`incident` 为 0；同窗口若人为注入一次非夹具 OOM（负控制），分类器必须报 `incident` 且 exit 1。分类器、三条取值、fixture 命名与 catalog 声明全部由测试与真实日志两路证据支撑。**已全部满足**（见下）。

## Evidence

Evidence 目录（`.quay/` 之外，绝对路径）：`/home/yale/work/quay-evidence/gap-oom-fixture-unit-naming-and-classifier/`（`README.md` 为索引；窗口内核日志、逐条记录、三份测试日志、AC1 测试日志与 catalog 输出都在其中）。

### AC1 — 分类器单测
`node --no-warnings --experimental-strip-types --test plugin/test/oom-classify.test.mjs` ⇒ **exit 0，16/16 pass**（`ac1-classifier-test.log`）。

### AC2 — grep 仪器：7 处命中（`ac2-grep.txt`，前 3 条原文）
1. `driver-anchor-memory-envelope.test.mjs:198` — `resolveAnchorEnvelope({… limitsRaw: "MemoryMax=256M" })`：**故意 OOM spawn 点**（紧随其后 `anchorLaunchArgv` 产出的 argv 带 `--unit=quay-negctl-oom-anchor-<ts>-<pid>.scope`）
2. `driver-anchor-memory-envelope.test.mjs:525` — **非 OOM** sibling 探针（`quay-anchor-sibling-probe-*`，sleep 30s）
3. `full-suite-runner-oom-policy.test.mjs:370` — **故意 OOM spawn 点**（runner env：`QUAY_TEST_SYSTEMD_RUN_UNIT=quay-negctl-oom-policy-runner-<ts>-<pid>.scope`）
4-6. `full-suite-runner-cgroup.test.mjs:1011 / 1020 / 1026` — 纯 `buildSystemdRunArgv` / `parseSystemdRunLimits` 断言，无 spawn
7. `full-suite-runner-cgroup.test.mjs:1225` — **故意 OOM spawn 点**（`--unit=${unit}`，`unit = quay-negctl-oom-cgroup-<ts>-<pid>.scope`）

### AC3 / AC4 — 真实窗口（容器内）
- 环境：从 `quay-ci-runner:sysd` 起一个**全新**容器 `27232995850e…`（systemd PID 1、node v24.21.0、python3），窗口用 `--cgroup-prefix docker-27232995850e…` 绑定到该容器的 cgroup 子树——内核日志是全宿主共享的，不绑定就没有「本次窗口」。
- 三个测试文件**整份**跑（各自 exit 0）：driver-anchor 15/15；oom-policy 30/30；cgroup 72 pass / 1 skipped / 0 fail。
- 标记：**5 条** `[quay-oom-fixture]`（unit / limit 见 `test-*.log`）。
- 内核日志 `kernel-window-A.log`（1057 行，11 条 `oom-kill:`）⇒ `{"expectedControl":5,"incident":0,"notEvaluated":0,"outOfWindow":6}`，**exit 0**。
  - `expectedControl`(5) == 标记条数(5)：两个互不派生的载体（内核 `oom_memcg=` / 测试 stdout）互证。
  - `outOfWindow`(6)：同一窗口里**别的项目/容器**的 OOM（自动名与 `quay-anchor-negctl-*`）——计数、⛔ 不静默丢弃。
  - `notEvaluated` 是独立键（本窗口为 0；「缺字段/读不懂」走它，⛔ 不并进 incident 或 expected-control）。
- **N = 5**：每次跑这三个文件的预期故意 OOM 次数 = 1 anchor(256M) + 3 policy(AC5 with/without 300M + AC2 runner 300M) + 1 cgroup(64M)。

### DoD — 同窗口注入一次非夹具 OOM（负控制）
同容器、同一窗口内注入一次**无 `--unit`** 的 64M OOM（自动名 `run-r…` = 真实事故的形状；命令见 `negative-control-injection.txt`）⇒ `{"expectedControl":5,"incident":1,"notEvaluated":0,"outOfWindow":6}`，**exit 1**；逐条记录里 5 条 `expected-control` + 1 条 `incident run-rb4103f8879a34a0da26efe961a2ff0ce.scope limit=67108864`。

### AC5 — catalog
`bash plugin/scripts/capability-catalog.sh` ⇒ **exit 0**，`summary: 453 scripts | 453 declared | 0 unclassified | 446 ship`（`ac5-catalog.txt`）。新脚本声明 6 条：QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER。

## Touches

- plugin/test/gate-script-base-adoption.test.mjs
- plugin/scripts/oom-classify.ts (new)
- plugin/test/oom-classify.test.mjs (new)
- plugin/test/full-suite-runner-cgroup.test.mjs
- plugin/test/full-suite-runner-oom-policy.test.mjs
- plugin/test/driver-anchor-memory-envelope.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- plugin/scripts/host-resource-adapter.ts
- tasks/gap-oom-fixture-unit-naming-and-classifier.md

两条需要说明的 Touches 条目（说明故意不写在列表行内：`normalizeTouchEntry` 只剥尾部 ASCII `(...)`，行内 em-dash 说明会让整行不再是路径 ⇒ 注册检查 fail-closed）：

- `plugin/scripts/capability-catalog-declarations.json` 是新脚本的登记点（真实路径；初版 Plan 少写了 `scripts/` 一级）。
- `plugin/scripts/host-resource-adapter.ts` 新增 `QUAY_TEST_SYSTEMD_RUN_UNIT` seam（oom-policy AC2 的 runner 轮要给它自己的 suite scope 命名；读点在**唯一**的 argv builder `launchArgv` 里，未设时行为逐字节不变，有单测钉住「只有 unit token 变了」）。

## ADR-007 dark axis

该轴仍暗,理由:本任务只新增一个 leaf 脚本（只 import node 内建 + gate-script-base）、一个测试文件与 adapter 的一处 env 读取点，未新增/删除任何既有模块之间的依赖边，L_D/L_G 结构对本次改动无信息量（archguard `detect_cycles` 读数 cycles=0，但快照 2026-12-07T01:55Z 早于本分支，按硬规则 4c 不以过期读数充数）。

## Blocker

**2026-12-11T11:42:08.181Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-oom-fixture-unit-naming-and-classifier.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-oom-fixture-unit-naming-and-classifier -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：ef6a4a91-c9e4-4435-abf9-2a8acfe9efb1
