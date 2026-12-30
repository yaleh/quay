---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-6c7fd635-r20261230T023847Z
title: "freshness-refresh: AC-207's newest evidence is 2026-12-23T15:52:59Z
  (carrier line 562) and the 2026-12-28 coldstart run refreshed only AC-201, so
  this subject was left on the older"
status: ready
labels:
  - gap
  - routine-filed
  - freshness-refresh
parent: null
children: []
extra: {}
---
## Finding
AC-207's newest evidence is 2026-12-23T15:52:59Z (carrier line 562) and the 2026-12-28 coldstart run refreshed only AC-201, so this subject was left on the older build with 17 commits of margin.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798598327959` · ts `2026-12-30T02:38:47.959Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-207`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `.quay/productization-verification.jsonl:562`
- `.quay/goal-freshness-margin.json`
- `plugin/freshness-producers.json`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face from this host with a target-recognized --driving-profiles; it writes AC-201/203/207/232 together

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-207` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T02:38:47.959Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-207`（routine `freshness-refresh`，runId `freshness-refresh-1798598327959`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-6c7fd635-r20261230T023847Z.md`

## Evidence

**处置 = 修掉：AC-207 的载体证据已在 `2026-12-30T02:57:18Z` 由派发链执行的 coldstart-face 运行真跑刷新；本 worker 复核该读数、把前后对比与负控制逐字落账。**
⛔ 不是「已注意到」结案。AC2 的另一半也照办：立案正文里「2026-12-28 只刷了 AC-201 ⇒ 像是 coldstart 跑到一半」这一归因
**是错的**，失败点见 ④。

### ① 处置前后读数（同一实现，逐字）

| 量 | 立案时（finding `2026-12-30T02:38:47.959Z`；`margin` 快照 `2026-12-30T02:30:51Z`） | 处置后（本轮实测） |
|---|---|---|
| AC-207 最新载体记录 | `.quay/productization-verification.jsonl:562`，`ts=2026-12-23T15:52:59Z`，`build_sha=25890cf8e968b7beacefa58300fab981321c55db`，`project_root=/home/yale/quay-verify-coldstart-25890cf8-root` | `:576`，`ts=2026-12-30T02:57:18Z`，`build_sha=51708276039d5c9873cf9e2558ef43166e57142a`，`project_root=/home/yale/quay-verify-coldstart-51708276-root`，`commit_sha=f1ceb05a226517f844a5c8d64af3c30f31642ee8`，`commit_files=["e2e-marker.txt"]`、`task_id=e2e-verify-207`、`task_status=done`、`gate_events=1`、`produced_by_driver=true` |
| `d`（交付面内容距离，`K=200`） | **187**（本轮对立案时那条 `build_sha` 复算，tip=`7afc395971181fbfaa182a183018e1c728dcb7e0`） | **3** |
| `margin = K − d` | 13（立案时点的快照读数为 17，tip 此后前移 4 个内容提交） | **197** |
| 比 `2026-12-30T02:57:18Z` 更新的 AC-207 记录数 | — | **0**（`:576` 即最新） |

判据本体（`goals/AC-214-交付证据必须新鲜-…md` 的 `criterion:`，用 `yaml.parse` 取出后 `bash` 执行；cwd = **本任务 worktree**，
载体是该 worktree 内 `.quay/productization-verification.jsonl` 的主检出只读副本）本轮逐字输出：

```
freshness GOAL-009-AC-201: 3/200 (margin 197)
freshness GOAL-009-AC-232: 3/200 (margin 197)
freshness GOAL-009-AC-205: 3/200 (margin 197)
freshness GOAL-009-AC-207: 3/200 (margin 197)
freshness GOAL-009-AC-203: 3/200 (margin 197)
freshness GOAL-009-AC-238: 68/200 (margin 132)
freshness GOAL-009-AC-239: 68/200 (margin 132)
EXIT=0
```

同一读数的原始形状（`plugin/freshness-producers.json` 的 `delivery_face.command` + `--from <sha> --json`）：

```json
{"state":"computed","distance":3,"contentCommits":3,"contentMerges":0,"bookkeepingMerges":1,
 "tip":"7afc395971181fbfaa182a183018e1c728dcb7e0",
 "reason":"3 = 3 non-merge commit(s) touching the delivery face + 0 merge(s) carrying independent content
  (1 merge(s) proved content-free: tree identical to the parents' clean auto-merge) over 51708276…»..develop"}
```

⚠️ AC-238/239 属 upgrade-face，不是本条 producer 的 subject，其 68/200 不是本轮产物、也没被本轮刷新。

### ② 负控制（硬规则 4：判据能取假，⛔ 不是恒绿）

- 同一谓词对**立案时那条** `build_sha` 干跑 ⇒ `{"state":"computed","distance":187, contentCommits=183, contentMerges=4,
  bookkeepingMerges=100}`，`margin=13` —— 与立案正文「17 commits 余量」同向同量级（差 4 = 立案后 develop 又前移的内容提交）。
  ⛔ 不是 0 ⇒ 「3/200」是这次运行的真实读数，不是谓词恒绿。
- 对不存在的 sha（40 个 0）干跑 ⇒ `{"state":"not-evaluated","distance":null,…}`、`rc=3`
  —— 「没查成」与「合格」不同形（硬规则 3b：`state` 三态，`distance` 缺失时是 `null` 而非 0）。

### ③ 真跑的落痕（同一 run，逐字可核）

- 远端 stdout（主检出只读）：`.quay/verify-coldstart-remote-B-51708276.log`
  `:62` `ac207 record written → /home/yale/quay-verify-coldstart-evidence-51708276.jsonl`；
  `:141` `E2E_CLOSURE_SELF_EVIDENCED=1`；`:143` `E2E_CLOSURE_AC207_WRITTEN_THIS_RUN=1`；`:149` `VERIFY-RC 0`；`:151` `EVIDENCE-LINES 10`。
- 载体新增 10 行为 `:569–:578`，`ts` 全为 `2026-12-30T02:57:18Z`；AC-207 就是其中的 `:576`。
- 同轮 AC88 行（`:577`）带 `target_profiles_status=configured` / `target_profiles_launcher=claude-fjdac` /
  `target_profiles_model=deepseek-v4-pro-anthropic` / `target_profiles_auth=token`
  ⇒ 这次运行的 `--driving-profiles` 正是**目标主机网关认得的那一份**，也就是本 finding 的 `suggestedAction` 要求的那个条件。
- ⚠️ 读法：同轮 AC88 的 `stepColdstart=False`（`coldstart(3) live=no`）在历次运行里同形，是数据不是缺陷 ——
  要读的是 `ac207 record written` 与载体新增行，⛔ 别把它读成「没刷新」。

### ④ AC2 的另一半：立案那个归因是错的（「失败在哪一步」逐字）

finding 的 rationale 写「the 2026-12-28 coldstart run refreshed only AC-201 …」。复核后 ⇒ **2026-12-28 那次根本不是 coldstart-face 运行**：

- 该次运行的远端日志 `.quay/verify-upgrade-remote-B-98710d3f.log:119` 逐字
  `E2E_CLOSURE_NOTE=--ac207-e2e 未传入 —— 本次运行未尝试 e2e（未评估 ≠ 不合格）`，且 `:102/:106` 记
  `AC238_EVALUATED=1` / `AC239_WRITTEN_THIS_RUN=1` ⇒ 它是 **upgrade-face** 产出者，按设计不写 AC-203/207/232。
- 它确实写了 AC-201（`:124` `ac201 record appended → /home/yale/quay-verify-upgrade-evidence-98710d3f.jsonl`），
  因为 `append_ac201_record` 是 `plugin/scripts/verify-deliver-coldstart.sh:9002` **无条件调用**的共享收尾
  （定义在同文件 `:922`，两个副面都走它）⇒ **「AC-201 新鲜」不构成「coldstart-face 跑过」的证据**。
- ⇒ 本 subject 落后的真实失败点不是「coldstart 跑到一半」，而是：**12-23 之后 coldstart-face 没有被跑过**，
  直到 `2026-12-30T02:57:18Z` 这次派发链运行；而登记面 `plugin/freshness-producers.json` 只把 `GOAL-009-AC-201`
  记在 coldstart-face 名下、没写 upgrade-face 也会追加它 ⇒ 读数者会把「AC-201 被刷」误读成「coldstart 部分完成」。
- ⚠️ 该误读在 `.quay/routine-findings.jsonl` 全量 5600 条里**只出现 1 次**（本轮立案）。
  按硬规则 12（新前置/新机制须先有发生率），本轮**只记为观察项，⛔ 不改** `plugin/freshness-producers.json`
  （也不给它加新前置）；若再现 ≥2 次，再把它升成登记面里的一条读数注记。

### ⑤ DoD#2（探针只立案不执行）

- 产出者由**派发链的 worker 会话**执行，⛔ 不是 routine/probe：`.quay/worker-round.jsonl`
  `2026-12-30T02:54:53.730Z` 的 `cold_start_inflight` 里列着同轮归档的兄弟任务
  `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-6c7fd635-r20261230T023847Z` —— 该 run 的 refresh 属它，
  本 worker 只**复核**（finding 的 `suggestedAction` 明写这一 run「writes AC-201/203/207/232 together」）。
- 例程侧逐字自证未执行产出者：同轮 `scan-round`（`.quay/routine-findings.jsonl:5595`）notes 结尾
  `No producer was executed; read-only throughout.`；`plugin/probes/freshness-refresh.md` 的
  `⛔ FILE ONLY. DO NOT EXECUTE ANY PRODUCER.` 边界未被越过。
- 本 worker ⛔ 没有再跑一次 20 分钟级跨机产出者：`:576` 已是该 run 的产物，重跑只会产出同一读数的第二份副本
  （且会再占用 B/C 两台的资源闸）。

### ⑥ 复发观测窗（Effect Prediction 的另一半，⛔ 不谎报为已测量）

- 同 `concept_key`（`freshness-refresh|freshness-stale-goal-009-ac-207`）在 `.quay/routine-findings.jsonl` 共 **5** 条
  （`2026-12-11`、`12-14`、`12-17`、`12-23`、`12-30` 本次立案）；处置后**零新增**。
- 但覆盖整个 120m 观测间隔的整窗读数要等**下一次**扫描轮（现无该轮记录）⇒ 本轮不为此编读数。

### ⑦ 成因观察（⛔ 不在本任务修）

「立案 → 派发链重跑产出者」这条链每次成立，但两次重跑之间没有任何东西在阈值前主动跑 coldstart-face，
所以本 subject 约每 3–7 天转一次红。阈值前的自动触发属 manager 层锚的选型，⛔ 不在本任务 `## Touches` 内。

### ⑧ 收尾 gate 的读数（本 worktree，逐字）

- `bash scripts/test.sh --for-task <本任务> --allow-thin` ⇒ **exit 0**：
  `selector selected 0 test files (thin allowed); nothing to run, full suite still runs at fan-in`；
  静态检查全 PASS —— `import-graph` `valueSccs=0 typeSccs=0 reverseEdges=0`、
  `sh-census` `duplicateCopies=0 symlinkedCopies=61`（`embeddedInterpreterLines=6907 ≤ 6907`）、
  `tmp-root-telemetry leaked=0 evaluated=true`。
- `registry-bare-filename-scan.ts --check --root <本 worktree>` ⇒ **exit 0**：
  `PASS: bare-filename scan found 11 referenced script(s) + 1098 extra-kind ref(s); … none in dead set (after=15)`。
- `anti-drift-touches-check.ts --task <本任务> --worktree <本 worktree> --merge-target develop` ⇒ **exit 0**：
  `0 actual file(s), all within declared Touches`（本任务只改任务体，`plugin/freshness-producers.json` 保持原样）。

### ADR-007（暗轴）

- L_D import-graph: files=847 edges=2822 valueEdges=2572 typeEdges=250 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true
- L_G：该轴仍暗,理由:本任务只复核并落账一次产出者运行的读数、改任务体，不改包依赖方向或模块结构（无新增 import 边、无新抽象），且本轮未运行 archguard 仪器 —— ⛔ 不把「没跑」写成 cycles=0。
