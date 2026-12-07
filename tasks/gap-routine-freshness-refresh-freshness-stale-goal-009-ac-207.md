---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207
title: "freshness-refresh: margin/K = -0.29 <= 0.117: d=258 delivery-face
  commits against K=200 (window already crossed) and the newest AC-207 record is
  2026-11-01T16:13:19Z, 870.55h old, "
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
margin/K = -0.29 <= 0.117: d=258 delivery-face commits against K=200 (window already crossed) and the newest AC-207 record is 2026-11-01T16:13:19Z, 870.55h old, while the most recent coldstart-face run (2026-12-07T05:49:40Z, build 26d11cfb, hosts B+C) appended AC-201/203/205/232 and no AC-207 record at all.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796684057567` · ts `2026-12-07T22:54:17.567Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`GOAL-009-AC-207`、`coldstart-face`
- 涉及文件：
- `plugin/freshness-producers.json:141`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl:439`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face from this host (host-b-ssh probe rc=0) on hosts B+C with a target-gateway-known --driving-profiles; expect the AC-207 leg to need attention — the last run produced no AC-207 record.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `GOAL-009-AC-207` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-07T22:54:17.567Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-207`（routine `freshness-refresh`，runId `freshness-refresh-1796684057567`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

**处置 = 【修掉】+ 产出者真跑 + 新记录落账（⛔ 不是「已注意到」）。** 复核发现 finding 表面说「证据旧」，
实际是 **AC-207 腿结构上跑不起来**：2026-12-06 新增的 driver 激活安全闸把「目标项目 profiles 的未提交修改」
判成脏树，e2e 的 `driver start` 被拒后 3600s 空轮询、运行在 transport 前被杀。修掉该前置后真跑产出者，
B/C 两台都写出了新的 AC-207 记录，判据由 `258/200 (margin −58)` 变 `0/200 (margin 200)`。

### ① 立案读数复核（⛔ 不引述上一轮）

- `.quay/goal-freshness-margin.json`（at `2026-12-07T22:55:26Z`）：`GOAL-009-AC-207: d=258, margin=-58, evidence_age_hours=870.7, evidence_ts=2026-11-01T16:13:19Z`。
- `delivery_face.command` 的**同一实现**独立重算（cwd = 本任务 worktree）：
  `node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts --delivery-face-distance --from e823c014ccce21afb344df1f4ca0f438a2f6386f --json`
  ⇒ `distance=258`（`242 non-merge + 16 content merges`，173 条记账 merge 剔除）。
- **负控制**（旧证据 sha `61a1ebb0600f…`）：同一谓词 ⇒ `distance=714` ≫ K ⇒ 该谓词能取假、不是恒绿。
- 最新 AC-207 载体记录仍为 `.quay/productization-verification.jsonl:439`（`ts 2026-11-01T16:13:19Z`）。

### ② 根因：AC-207 腿【结构上跑不起来】，不是证据「旧」

- 2026-12-07 那次 coldstart-face 的 B/C 日志逐字：`E2E_CLOSURE_NOTE=--ac207-e2e 未传入 —— 本次运行未尝试 e2e`；
  `.quay/anchor.log` 同轮记录写明原因：带 `--ac207-e2e` 的**首跑**在目标机被
  `refusing start; … tracked files or index contain uncommitted changes` 拒绝，e2e 退化成 3600s 空轮询，
  运行在 transport 前被杀；第二跑因此去掉该腿，故 AC-201/203/205/232 刷新而 AC-207 零记录。
- 拒绝来自 2026-12-06 新增的共享 fast activation safety gate（`packages/quay/src/kernel/control-state.ts:194`，
  commit `700003d1e`），它按 `git status --porcelain=v1 --untracked-files=no` 判「tracked 未提交」。
- 脏树来源：`verify-deliver-coldstart.sh` 的 `configure_target_profiles` 在 quay-init 自动提交**之后**
  `sed` `.quay/profiles.yml`，留下 tracked 未提交修改。**直接量**：host B 的 2026-12-07 目标根
  `/home/yale/quay-verify-coldstart-b6318294-root` ⇒ `git status --porcelain --untracked-files=no` = ` M .quay/profiles.yml`
  （2026-11-01 的成功根 `e823c014` 同一形态，只是当时还没有那道闸）。

### ③ 修掉（本任务 Touches 内的唯一代码改动）

`plugin/scripts/verify-deliver-coldstart.sh` 的 `configure_target_profiles()`：写完 profiles 后，在 git 目标里
把该改动**提交**（subject 用 `chore(quay-init):` 前缀 ⇒ 冷启动活性直接量仍排除它，硬规则 4b；`.quay/` 路径
对 AC-207 实现提交选择器是记账，不会被误选）；提交失败打印 WARNING（不静默）。commit `5bb93d21e`。

- **负/正控制（当场在 host B 的真实脏根上，⛔ 不是推理）**：
  - 脏树（未修）：`quay driver start --kind promotion --root …` ⇒
    `refusing start; shared fast safety check blocked activation: - tracked files or index contain uncommitted changes`
  - 提交后（修复动作）：`git status` 空 ⇒ `started: anchor pid=… kind=promotion`，`driver_alive=1`（随后 `driver stop` 清除）。
- **回归控制**：`--selfcheck` 新增 `target-profiles(commit)` 控制 ⇒
  `clean_after_configure=1 dirty_after_undo=1`（撤掉提交即复现脏树），整套 `--selfcheck` PASS / exit 0。

### ④ 产出者真跑（逐字命令 + 结局）

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --ac207-e2e --hosts "B C" --force \
  --root /data/home/yale/work/quay \
  --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

build `e6392d4902d6`（运行起点的 develop tip；日志 `.quay/verify-coldstart-remote-{B,C}-e6392d49.log`）：

| host | 修复动作逐字 | ⑤ 直接量 | 配对/完整性 |
|---|---|---|---|
| B `orangevps` | `target-profiles: committed .quay/profiles.yml (9ff0ac1)` | `task_status=done commit_sha=916bf6e75450 commit_files=["e2e-marker.txt"] gate_events=1 produced_by_driver=1`；`ac207 record written` | `E2E_CLOSURE_SELF_EVIDENCED=1`；`evidence-completeness COMPLETE present=6`；`e2e-pairing E2E-PAIR OK` |
| C `instance-20221019-1509` | `target-profiles: committed .quay/profiles.yml (aadd1a2)` | `task_status=done commit_sha=b05d9bdf2369 commit_files=["e2e-marker.txt"] gate_events=1 produced_by_driver=1`；`ac207 record written` | `E2E_CLOSURE_SELF_EVIDENCED=1`；C 的 `PARTIAL missing=GOAL-009-AC-205` 是 `delivery_outcome=held` 的可区分三态（C 无允许入站的活会话），⛔ 与 AC-207 无关 |

（整体 `--verify-coldstart PARTIAL` 只由 C 的 AC-205 `held` 造成；B 的 `evidence-completeness COMPLETE` 与两台
`E2E-PAIR OK` 表明 AC-207 的闭合。**

### ⑤ 载体新记录（真实生产载体 `.quay/productization-verification.jsonl`）

```
:469 {"build_sha":"e6392d49…","ts":"2026-12-07T23:08:26Z","ac":"GOAL-009-AC-207","host":"orangevps","project_root":"/home/yale/quay-verify-coldstart-e6392d49-root","commit_sha":"916bf6e754509be29827cce394942bb9ddeed069","commit_files":["e2e-marker.txt"],"task_id":"e2e-verify-207","task_status":"done","gate_events":1,"produced_by_driver":true}
:478 {"build_sha":"e6392d49…","ts":"2026-12-07T23:19:33Z","ac":"GOAL-009-AC-207","host":"instance-20221019-1509","project_root":"/home/yale/quay-verify-coldstart-e6392d49-root","commit_sha":"b05d9bdf2369c8912aeecc36c8924626cdf85857","commit_files":["e2e-marker.txt"],"task_id":"e2e-verify-207","task_status":"done","gate_events":1,"produced_by_driver":true}
```

### ⑥ 处置后读数（同一判据、cwd = 主检出）

`goals/AC-214-*.md` 的 `criterion` 逐字执行 ⇒

```
freshness GOAL-009-AC-207: 0/200 (margin 200)
```

（立案时 `258/200 (margin −58)`；同轮其余主体亦绿。整体 EXIT=1 只剩 `GOAL-009-AC-239: 263/200 (margin −63)`
—— **另一个主体**，其处置任务 `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-139c5b66` 独立在办，
⛔ 不计入本任务。）

该轴仍暗,理由:本任务只修一条跨机验证脚本的「目标项目 profiles 未提交 ⇒ driver 激活被拒」前置并刷新交付证据，未产生 import-graph 结构性 delta，故不测 L_D/L_G。

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/verify-deliver-coldstart.sh`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207.md`
