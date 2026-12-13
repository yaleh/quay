---
id: gap-fan-in-ff-failure-touches-starvation
title: ff 失败后 touchesDisjointOrAged 把重派饿了 87h：三个放宽方向与待裁定问题（只读 finding）
status: ready
labels:
  - gap
  - touches-orthogonality
parent: null
children: []
extra:
  schema: execution
---
## Finding

`ff`（fast-forward 落地）失败后，任务回到 ready 池，被 `touchesDisjointOrAged` 饿了 **87.6 小时**
才被重新派发。这不是 ff 本身慢，而是「重派被文件重叠谓词无限期挡住」。

### 一、生产链路（逐字读数）

| 时刻 (UTC) | 事件 | 载体 |
|---|---|---|
| 2026-12-08T12:37:46 | `ff` step-end `ok=false`（reason 为空） | `.quay/fan-in-step-trace.jsonl` |
| 2026-12-08T12:40:10 | `ff` step-end `ok=false`（第二次，同一次会话内的重试） | 同上 |
| 2026-12-12T03:00:58 | `worker-round` filter_trace：`touchesDisjointOrAged waitedMinutes=5225` | `.quay/worker-round.jsonl` |
| 2026-12-12T04:02:13 | 下一次 `merge-develop` 开始（距上一次 ff 失败 **5242 分钟 = 87.4h**） | `.quay/fan-in-step-trace.jsonl` |
| 2026-12-12T04:15:59 | `ff-escalation-resolved` | `.quay/fan-in-ff-escalations.jsonl` |

任务：`gap-ac443-codex-resident-create-catalog-mismatch`（ccu），5 次 fan-in 尝试，cycle 5300 分钟，
其中 **5257 分钟是重试等待**。

### 二、机制（为什么 aging 没救它）

- 判定点：`plugin/scripts/driver-filters.ts:630` 的 `touchesDisjointOrAged` → `judgeLiveRelax`（`:450`）。
- 放宽条件是五条合取；其中第⑤条 `overlap-shared`（`:496`）要求**重叠面全部**落在 `shared_files` 白名单内。
- ccu 的 `loop.touches_relax:`（`.quay/config.yml`）= `mode: shadow`，`shared_files` **只有一项**：
  `scripts/suite-duration-baseline.tsv`。
- 该任务的重叠面是 `server/modules/providers/**` 的**源码** ⇒ 不在白名单 ⇒ `wouldRelax=false` ⇒ 永不放行。
- `waitedMinutes=5225` 远大于 `after_minutes: 30`，说明 **"等得够久"这一条早已满足**；卡住的是白名单，
  不是等待时长。⇒ 单纯延长 `after_minutes` 不会有任何效果。

### 三、三个方向（不等权）

#### A. 按**任务状态**放宽（推荐但待裁定）

判据形状：在 `judgeLiveRelax` 的短路链里增加一条与 `overlap-shared` 并列的短路——
**候选任务的分支相对 mergeTarget 已有提交**（`taskBranchHasCommits(root,id) === true`，该函数已存在，
`worker-driver.ts:6331` 已在用）⇒ 视为「重派一个已开工任务」，允许重叠。
理由：这类任务不是"新开一条冲突面"，而是"把已有产出落地"；它已经过一到多轮 fan-in，重叠是既有事实，
不是新引入的风险。名额仍受 `max_relaxed_inflight` 约束。

**待裁定点**：放宽后的 merge 冲突由谁承担？放行两个 touching-source 的任务会**真实地**产生
`merge-develop` 冲突（不是理论风险），冲突时需要一次人工/语义合并。需要人决定：
「宁可任务饿 87h，还是偶尔多一次 merge 冲突」。

#### B. 扩大 `shared_files`（不推荐）

把热点源码白名单化。**有回滚前科**：ccu `.quay/config.yml:75-81` 逐字记录，第 7 次放宽派发
（`codebuddy-skills-plugin-roots-and-mcp-scopes`，waited 241m）以
`merge-develop: CONFLICT (content): Merge conflict in scripts/suite-duration-baseline.tsv` 失败，
随后 `mode` 从 `live` 回滚到 `shadow`。⇒ 这条方向已被生产证据否决过一次。

#### C. 饥饿上报（零风险，但不解决 87h）

不改放宽语义，只在 `worker-round` 输出「ready 且只被 touches 挡、`waitedMinutes` 超过阈值」的清单，
让 manager 层看得见。代价：看得见但不解决。

### 四、需要人裁定的问题

一句话：**是否允许「已有提交的重派任务」按任务状态放宽 `touchesDisjointOrAged`，
以偶尔的一次 merge 冲突换取最长 87h 的饥饿消失？**

## Acceptance Criteria

- [ ] AC1 链路可从载体一条命令复现：`node -e "..."`（见 §一）逐字打印 5 个时刻与 87.4h 差值；
      输出贴进 §Verification。
- [ ] AC2 三个方向**不等权**且 A 被显式标注「推荐但待裁定」：
      `grep -c '推荐但待裁定' tasks/gap-fan-in-ff-failure-touches-starvation.md` 打印 `1`。
- [ ] AC3 方向 B 的否决理由可核：正文点名 `.quay/config.yml` 的回滚段与冲突文件名
      （`grep -c 'suite-duration-baseline.tsv' tasks/gap-fan-in-ff-failure-touches-starvation.md` ≥ 1），
      且给出该文件在 ccu 配置里的行号区间。
- [ ] AC4 待裁定问题收敛为一句话，且**只问一件事**（放宽或放宽）：正文 §四 的句子逐字可引，
      `grep -c '是否允许' tasks/gap-fan-in-ff-failure-touches-starvation.md` 打印 `1`。

## Definition of Done

- [ ] AC1–AC4 全部通过，命令与原始输出逐字贴进本任务 §Verification（含 AC1 的完整时刻表）。
- [ ] 本任务**只改任务体**，不改任何源码/配置；`git diff --stat` 只列出 `tasks/<id>.md` 一个文件。
- [ ] `node packages/quay/bin/quay.js task check gap-fan-in-ff-failure-touches-starvation --root .` 通过
      （finding 形状：`## Finding` + AC + DoD 齐全）。
- [ ] `node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-fan-in-ff-failure-touches-starvation --worktree <worktree> --merge-target develop` 打印 `ANTI-DRIFT OK`。
- [ ] 裁定请求已明确交给人：正文 §四 的问题句 + 本任务停在 needs-human（由人裁定 A 是否放行），
      ⛔ 不由执行者自行选择方向。

## Touches

- tasks/gap-fan-in-ff-failure-touches-starvation.md

## Dark Axis

该轴仍暗，理由：本任务只做只读取证与设计裁定，不新增模块间 import 边、不新增包依赖、不改任何生产默认、
并发与资源行为，L_D/L_G 的依赖图与环结构与改动前相同，故无可采的数值读数。