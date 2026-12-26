# semantic / report 两平面 —— job、role、载体、控制面与晋升规则

**Status:** live reference（本文件只描述两平面的**身份与控制面关系**；命令清单的正本是
`quay --help` 的 `report` / `semantic` 两段，字段的正本是代码，⛔ 本文不复制它们的清单）。
**任务：** `tasks/gap-semantic-report-plane-docs.md`（GOAL-923 S6）。
**范围：** 只覆盖 **Phase 1（身份分离）**。Phase 2 的合并/复用讨论不在本文，也不得据本文宣称
Phase 2 已经定案。

> **为什么需要这份文档。** 角色分离之前，semantic 维护借用 `meta-driver`、report 生成借用
> `task-worker` 的身份：一条调用记录里看得见「谁被启动」，看不见「在做什么」，两个 job 在
> 账本上不可区分。GOAL-923 把它们拆成两个第一等平面之后，operator 需要一处能回答三个问题：
> **这两个平面各自是什么？谁在跑？现在跑到哪了？** 本文就是这三个问题的可读入口。

---

## 1. 两个平面是什么

| 平面 | 做什么 | job（做什么） | role（谁被启动） | profile |
|---|---|---|---|---|
| **semantic 维护** | 把 task body 拆成 canonical section，逐 section 抽取语义，结果进内容寻址缓存 | `semantic-extraction` | `semantic-extractor` | `llm-default` |
| **报告生成** | 把整个 task store 冻结成 snapshot，做 CJK 感知的 map/reduce，产出全历史报告 | `report-map-reduce` | `report-synthesizer` | `llm-default` |

**五个身份词各有各的问题，⛔ 不能互相推断**（这也是「role 不再是 job 的唯一线索」的含义）：

- **job** —— 这次调用**在做什么**（`semantic-extraction` / `report-map-reduce`）。由**调用方声明**，
  ⛔ 不从 role 名反推。
- **role** —— 这次调用**以谁的身份被启动**（`semantic-extractor` / `report-synthesizer`）→
  解析到 profile → launcher + model。
- **declaredModel** —— profile 给这个 role 声明的 `--model`（`null` ⇔ 没有发这个 flag，launcher
  用自己的默认值；⛔ 不是「unknown」）。
- **servedModel** —— launcher **实际服务这次调用**的模型，从 stream 读（`result.modelUsage` 键 →
  最后一条 `assistant.message.model` → `system/init.model`）。⛔ 不是 `declaredModel` 的别名：
  alias 与 served 可以不同。`null` ⇔ launcher 未报告，必须附具名 reason（「未报告」与「没去读」
  不同形）。一次 run 内出现多个不同值时**按去重集合记录**（或单值 + 具名规则，逐 call 明细必须
  保留），⛔ 不得静默丢弃差异。（判据：`goals/AC-1046-*.md`；两平面顶层 `provenance` 都记录它。）
- **transport** —— 调用**怎么被承载**（`claude-code` = 真实 launcher，prompt 走 stdin；`replay` =
  answer 来自 fixture）。没有 `unknown`：说不清的调用方必须 fail-closed 或写 `null`。

**单一正本：** role/job/profile 名都在 `packages/quay/src/core/profile-roles.ts`
（`SEMANTIC_EXTRACTOR_ROLE` / `REPORT_SYNTHESIZER_ROLE` / `SEMANTIC_EXTRACTION_JOB` /
`REPORT_MAP_REDUCE_JOB` / `BATCH_JOB_PROFILE` / `REQUESTED_PROFILE_ROLES`）。⛔ 不在调用点各写一份
字符串——那会同时躲开 coverage checker 的两条读法。

**profile 载体：** `plugin/.quay/profiles.yml`（`quay init` 逐字铺进消费者 `.quay/profiles.yml` 的
那一份）。`llm-default` 是 **batch job profile**——一次 job 一次 `claude -p`，**不是任务执行
profile**（任务执行仍是 `worker-default` / `fix-worker`）。Phase 1 它逐字镜像 `worker-default` 的
launcher/model/auth ⇒ 把 job 切到它只改 provenance，**行为、prompt、结果都不变**。
覆盖关系由 `plugin/scripts/profiles-role-coverage-check.ts` 取假（删掉任一 role 声明会 RED）。

---

## 2. 运行载体（谁写、谁读）

两平面都是**运行时状态，不是配置**，都在 `.quay/` 下且被 gitignore。

### semantic 平面 —— `.quay/semantic-cache/warmup/<runId>/`

| 文件 | 写入语义 |
|---|---|
| `snapshot.json` | 冻结输入，write-once |
| `run.json` | 生命周期 + 计数器 + 每轮摘要 + **provenance**（原子重写） |
| `journal.jsonl` | append-only 尝试账本（调用**前**写 attempt-start，调用**后**写 attempt-end） |

### report 平面 —— `.quay/reports/`

| 路径 | 写入语义 |
|---|---|
| `runs/<runId>/run.json` | run manifest：phase、`modelCalls`、provenance、`latestPromotion` |
| `runs/<runId>/report.json` | 不可变报告（一旦写下不再覆盖） |
| `latest.json` | 指向「正式」报告的**指针**（晋升规则见 §4） |
| `model-shards/<snapshotId>/` | 已完成 shard 的缓存（重试只重跑失败项） |

**读取的正本**（⛔ 不在别处再 `JSON.parse` 同一文件，硬规则 5b）：

- `packages/quay/src/core/semantic-warmup-carriers.ts` —— warmup 载体读取器
- `packages/quay/src/report/report-run-store.ts` —— report 载体读取器 + `latest` 晋升判定
- `packages/quay/src/model-batch-inventory.ts` —— 两族的**只读投影**（`quay driver status --all` 的
  `semantic` / `report` 行就是它）

---

## 3. 控制面（一个权威读法 + 一个只读投影）

| 读法 | 命令 | 地位 |
|---|---|---|
| **semantic status** | `quay semantic warmup status <runId>` | **权威**：run 生命周期、coverage、每轮的 provenance |
| **report status** | `quay report status [--run <runId>]` | **权威**：runId / phase / provenance；不给 runId 时读该族最新的 run |
| 只读投影 | `quay driver status --all` | 把**同一个**载体投影成 `semantic:` / `report:` 两行 |

- ⛔ **`driver status --all` 不是 driver kind。** 两平面都没有 supervisor、没有 control state、
  没有东西可以 `start`/`stop`；它们只是被**读**进同一份「这个 workspace 正在跑什么」的清单。
  因此 `--kind semantic` 不存在，也不应该存在。
- **五态必须可区分**（硬规则 3b）：
  `absent`（载体不存在——一个**读数**，`evaluated` 仍为 true）｜`not-evaluated`（载体在但读不懂，
  `evaluated:false` + 具名 `reasons`）｜`active`（在跑、非终态）｜`completed`（载体自己的成功终态）｜
  `failed`（非成功的终态，`failed`/`cancelled` 都归这里）。
- **`carrierState` 保留载体原词**（semantic：`running|paused|completed|failed|cancelled`；report：
  `queued|running|succeeded|failed|cancelled`）。⛔ 五态判定与载体原词不折叠进同一字段——否则
  `paused`、`queued`、`cancelled` 都无法读出。
- **读不到就是 `null` + 理由**，⛔ 不回填 0/false（那是「读到了，值是零」的形状）。
  `alive` 与 `state` 是**两个独立读数**：carrier 头仍写 `running` 而进程已死 ⇒
  `active` + `alive:false` + 理由，⛔ 不是「健康地在跑」。

---

## 4. 晋升规则（谁可以持有 `latest.json`）

**周期刷新与手动 `report run` 遵守同一条规则**（AC-1004 / AC-1017；判定只有一处：
`assessLatestEligibility` in `packages/quay/src/report/report-run-store.ts`）。

一份报告**只有**同时满足下列条件才可移动 `latest.json`：

1. 冻结 snapshot **完整**（`snapshot.complete === true`、`taskCount` 是整数、`tasks` 长度等于它）；
2. coverage 为正且五态之和等于 `sections`，`dangling === 0`；
3. `items` 非空；
4. 真的跑过 Claude map/reduce：`modelSynthesis.source === "model"`、`modelCalls > 0`、
   `servedModel` 非空；
5. `usage.unavailable !== true` 且 `usage.actual` 有限；
6. `mapReduce.chunks > 0`；
7. **每一条** citation 逐字段绑定到它引用的 section 行（`sourceHash` / `sectionKey` / `objectId`）。

⇒ deterministic（`--no-model-synthesis`）、partial、空报告、failed、cancelled **都会写下自己的
report，但不移动 `latest`**；`run.json` 的 `latestPromotion.reasons` 逐条具名拒绝原因。
`report preview` 永远不写 `latest.json`（provisional 语义，⛔ 不改）。

---

## 5. Phase 1 边界（⛔ 这些不是「还没做」，是「本阶段明确不做」）

- **不合并** `semantic-extractor` / `report-synthesizer`：它们是两个 role，不是同一个 role 的两个名字。
- **不引入 raw LLM / HTTP completion provider**：模型调用只经工作区自己的 Quay Claude launcher。
- **不新增 driver kind**：`DRIVER_KINDS` 闭集不变（`goal,meta,outer,promotion,quality,worker`）。
- **不改任务执行语义**：`task-worker` / `fix-worker` 职责不变。
- **不改模型**：两个新 role 在 Phase 1 继承现有模型（`llm-default` 逐字镜像 `worker-default`）。
- **冷启动仍是 operator batch**：`quay semantic warmup start` 的 detached runner 语义不变。

Phase 2（是否合并/复用）以本阶段的行为基线为输入，⛔ 本文不预设结论。

---

## 6. 相关正本

- 目标：`goals/GOAL-923-quay-的语义维护与报告生成是第一等平面-显式-role-job-provenance-一致控制面与单一-latest.md`
- 控制面清单判据：`goals/AC-1016-goal-923-的-semantic-report-运行必须进入只读控制面清单-并与各自-status-命令对账.md`
- provenance 判据：`goals/AC-1019-goal-923-的冷启动必须记录-job-role-model-transport-provenance-并由-sem.md`
- latest 晋升判据：`goals/AC-1004-goal-920-的正式-latest-只由-冻结-snapshot-完整覆盖-实际-claude-map-reduce.md`、
  `goals/AC-1017-goal-923-的周期与手动-report-路径必须遵守同一条-latest-晋升规则.md`
- 行为基线（角色分离前后逐字段相等）：`tasks/gap-semantic-report-plane-baseline.md`
- 代码入口：`packages/quay/src/core/profile-roles.ts`、`packages/quay/src/model-batch-inventory.ts`、
  `packages/quay/src/cli/semantic-warmup.ts`、`packages/quay/src/cli/report.ts`、
  `packages/quay/src/cli/driver.ts`、`packages/quay/src/report/`、`packages/quay/src/semantic/`
