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
depends_on: []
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

## Acceptance Criteria

- [ ] `node --no-warnings --experimental-strip-types --test plugin/test/oom-classify.test.mjs` exit 0；三条取值各有正臂与负控制：自动名 OOM 行 ⇒ `incident`，`quay-negctl-oom-*` 行 ⇒ `expected-control`，缺 `oom_memcg`/缺 limit 的行 ⇒ `not-evaluated`（⛔ 不是 `incident`，也⛔ 不是 `expected-control`）。
- [ ] 三处 fixture 的 spawn argv 全部带 `--unit=quay-negctl-oom-…`：`grep -n "MemoryMax=64M\|MemoryMax=256M\|MemoryMax=300M" plugin/test/full-suite-runner-cgroup.test.mjs plugin/test/full-suite-runner-oom-policy.test.mjs plugin/test/driver-anchor-memory-envelope.test.mjs` 的每一处命中行附近都有对应 `--unit=quay-negctl-oom-`；记录命中条数并打印前 3 条原文（硬规则 2：零计数要另配已知为真的样本干跑）。
- [ ] 真实套件窗口读数：同一时间窗内跑上述三个测试文件（或一次 `scripts/test.sh`），分类器 `--summary` 输出 `expectedControl >= 3`、`incident == 0`、`notEvaluated` 为独立取值；窗口起止与逐条记录存入 `.quay/` 之外的 Evidence 目录并在任务里引用。
- [ ] `[quay-oom-fixture]` 标记在真实测试日志里出现，且条数与分类器在该窗口数到的 expected-control 相等（标记与内核读数互证，而不是自证）。
- [ ] `bash plugin/scripts/capability-catalog.sh` 的 unclassified 计数为 0（新脚本已声明），退出码 0。

## Definition of Done

一次真实的 suite 窗口（容器内或宿主 dev loop 均可）结束后，对**该窗口的真实内核日志**运行 `oom-classify.ts`：所有故意 OOM 都归为 `expected-control` 并带 `quay-negctl-oom-*` 单元名，`incident` 为 0；同窗口若人为注入一次非夹具 OOM（负控制），分类器必须报 `incident` 且 exit 1。分类器、三条取值、fixture 命名与 catalog 声明全部由测试与真实日志两路证据支撑。

## Touches

- plugin/scripts/oom-classify.ts (new)
- plugin/test/oom-classify.test.mjs (new)
- plugin/test/full-suite-runner-cgroup.test.mjs
- plugin/test/full-suite-runner-oom-policy.test.mjs
- plugin/test/driver-anchor-memory-envelope.test.mjs
- plugin/capability-catalog-declarations.json
- tasks/gap-oom-fixture-unit-naming-and-classifier.md
