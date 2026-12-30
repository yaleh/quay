---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-6c7fd635-r20261230T023847Z
title: "freshness-refresh: AC-203's newest evidence is 2026-12-23T15:52:59Z
  (carrier line 557, age 154.63h) and only 17 commits of window remain, below
  the 0.0936 fraction a coldstart-face"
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
AC-203's newest evidence is 2026-12-23T15:52:59Z (carrier line 557, age 154.63h) and only 17 commits of window remain, below the 0.0936 fraction a coldstart-face run started now would need to finish inside the window.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798598327959` · ts `2026-12-30T02:38:47.959Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-203`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `.quay/productization-verification.jsonl:557`
- `.quay/goal-freshness-margin.json`
- `plugin/freshness-producers.json`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face from this host (ssh to B returns rc=0) with --driving-profiles set to the file host B's gateway recognizes, refreshing AC-201/203/207/232 in one run

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-203` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T02:38:47.959Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-203`（routine `freshness-refresh`，runId `freshness-refresh-1798598327959`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-6c7fd635-r20261230T023847Z.md`

## Evidence

**处置 = 修掉（重跑 coldstart-face 产出者，AC-203 的证据已被刷新：`d` 184 → **0**，`margin` 16 → **200**，`evidence_age_hours` 154.63 → **0.51**）。**
⛔ 不是「已注意到」结案。AC2 的后半句也照办：本轮唯一没走完的那一步（host C 的 AC-207 e2e 腿）逐字写明失败点，见 ②。

### ① 复核：立案读数 → 处置后读数（同一实现，逐字）

| 量 | 立案时（finding `2026-12-30T02:38:47.959Z`；margin 快照 `2026-12-30T02:30:51Z`） | 本轮实测（margin 快照 `2026-12-30T03:28:03Z`） |
|---|---|---|
| AC-203 最新载体记录 | `.quay/productization-verification.jsonl:556/:557`，`ts=2026-12-23T15:52:59Z`，`build_sha=25890cf8e968b7beacefa58300fab981321c55db` | `:570/:571`，`ts=2026-12-30T02:57:18Z`，`build_sha=51708276039d5c9873cf9e2558ef43166e57142a`（host `orangevps`，`kind=promotion` + `kind=goal`） |
| `d`（交付面内容距离，`K=200`） | 183（快照）/ 184（本轮复算：快照后 develop 又前进 1 个任务提交） | **0** |
| `margin = K − d` | 17 / 16 | **200** |
| `evidence_age_hours` | 154.63 | **0.51** |

判据本体（`goals/AC-214-…md` 的 `criterion:` 折叠块，`YAML.parseAllDocuments()[0].get("criterion")` 取出后 `bash` 执行，cwd = **主检出**——载体是 gitignored 运行产物，只在主检出存在）：

```
freshness GOAL-009-AC-201: 0/200 (margin 200)
freshness GOAL-009-AC-232: 0/200 (margin 200)
freshness GOAL-009-AC-205: 0/200 (margin 200)
freshness GOAL-009-AC-207: 0/200 (margin 200)
freshness GOAL-009-AC-203: 0/200 (margin 200)
freshness GOAL-009-AC-238: 65/200 (margin 135)
freshness GOAL-009-AC-239: 65/200 (margin 135)
EXIT=0
```

`.quay/goal-freshness-margin.json` 本轮写出的直接量：`at=2026-12-30T03:28:03Z`、`producer_latest_ts=2026-12-30T02:57:18Z`、
`GOAL-009-AC-203 = {d:0, margin:200, evidence_ts:2026-12-30T02:57:18Z, evidence_age_hours:0.51}`。
⚠️ AC-238/239 不是本条 producer 的 subject（属 upgrade-face），其 65/200 不是本轮的产物，也没被本轮刷新。

⚠️ **快照会随后自然前进（⛔ 不是「又变红了」，也 ⛔ 不是又跑了一次产出者）**：本轮收尾时 goal 层在
`2026-12-30T04:03:57Z` 又执行了一次判据 ⇒ `GOAL-009-AC-203 = {d:3, margin:197, evidence_age_hours:1.11, evidence_ts:2026-12-30T02:57:18Z}`。
`d` 的 0→3 是 `02:57:18Z` 之后 develop 上新增的**交付面内容提交**；`producer_latest_ts` 仍是 `2026-12-30T02:57:18Z`，
`evidence_ts` 未变 —— 同一个产出者运行，没有第二次运行。上表 `d=0 / margin=200` 是 `03:28:03Z` 那次判据的读数。

### ② 实际执行的命令（逐字）与两条腿的真实结果

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --ac207-e2e \
  --hosts "B C" --force --root /data/home/yale/work/quay \
  --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

- 起跑 `2026-12-30T02:52:58Z`；构建基线（develop tip）= `51708276039d5c9873cf9e2558ef43166e57142a`；
  `tgz_sha256=284bcaf3885cfff9797e28be4e81eaf811262919ed85ad62def76801cc2275b6`。
  生产日志（本 worker 的 worktree，⛔ 不是主检出）`<worktree>/.quay/deliver-coldstart-20261230.log`；
  本地产物 `.quay/verify-coldstart-remote-B-51708276.log`、`.quay/verify-coldstart-evidence-B-51708276.jsonl`。
- `--driving-profiles` 用的是**目标主机网关认得**的那一份（`worker-default.model=deepseek-v4-pro-anthropic`），⛔ 不是本仓 `.quay/profiles.yml`（其 `v4.1flash` 是驱动主机专属）。
  开跑前实测两台主的 launcher 都认这个名字：`claude-fjdac -p "reply with exactly: MODEL-OK" --model deepseek-v4-pro-anthropic` ⇒ **B 与 C 均 `MODEL-OK` / rc=0**（两机 `~/.local/bin/claude-fjdac` 导出的 `ANTHROPIC_DEFAULT_{HAIKU,SONNET,OPUS}_MODEL` 与该 profile 一致）。
- **host B（orangevps）腿：完整。** `remote verify rc=0` / `EVIDENCE-LINES 10` / `EVIDENCE-TRANSPORT appended=10` /
  `evidence-completeness COMPLETE present=6` / `e2e-pairing E2E-PAIR OK host=orangevps roots=/home/yale/quay-verify-coldstart-51708276-root`。
  远程日志 `:34/:36` `ac203 record written (kind=promotion/goal)`、`:42` `ac232`、`:62` `ac207 record written`、
  `:141-144` `E2E_CLOSURE_SELF_EVIDENCED=1` + `E2E_CLOSURE_AC203_WRITTEN_THIS_RUN=1` 且 AC-203/AC-207 同一 `project_root`、
  `:149` `VERIFY-RC 0`。新载体行 `:569–:578`（10 条，全部 `ts=2026-12-30T02:57:18Z`）。
- **host C（ad-arm1）腿：coldstart 段写出、e2e 段未完成 —— 失败点 = 该机资源闸。**
  C 在 `2026-12-30T03:07:07Z` 已把 6 条证据写进远端 `/home/yale/quay-verify-coldstart-evidence-51708276.jsonl`
  （含 **AC-203 `kind=promotion` + `kind=goal`**、AC-232、AC-205 等），但其 AC-207 e2e 腿自 `03:27` 起停在
  该机 `.quay/worker-round.jsonl` 的 `resource-gate-wait`：`cpu_stall_avg300=65.62 > cpu_limit=60.0`、`loadavg≈5`、`in_flight=0`
  ⇒ 不是模型/profile 问题（远端无 `Invalid model name` / `unrecognized_model` 失败签名）。
  随后生产者在 `2026-12-30T03:52:56Z` 到达本次 worker 会话的 60 分钟后台预算上限被停止
  ⇒ **C 侧证据未 transport 回本地、生产者退出码非 0**。
  ⛔ 因此本条**不**主张「`--hosts "B C"` 整轮成功」；主张的是 **AC-203 这个 subject 已被刷新**，且 C 腿停在哪一步有逐字读数。
  C 侧孤儿 verify 进程受其自身 poll 窗口约束，会自行结束；本地遗留的 `deliver-worktree-51708276039d` 与 `deliver-build-51708276039d` 已清掉。
  （该资源闸在现有证据里只出现 **1** 次；同一条 producer 的 2026-12-14 C 腿 `VERIFY-RC 1` 并非资源闸（`resource-gate` 命中 0）。
  ⇒ 本轮**不改** `plugin/freshness-producers.json` 的 `preconditions`：单样本不足以把一条瞬时负载现象升成前置（硬规则 12）。）

### ③ 负控制（硬规则 4：判据能取假，⛔ 不是恒绿）

同一谓词对**本轮之前**那条 build_sha（`25890cf8e968b7beacefa58300fab981321c55db`，即立案时 AC-203 对应的记录）
在本轮跑完之后重算 ⇒ `distance=184`（`contentCommits=180` + `contentMerges=4`，99 个 merge 被证为空内容）。
⛔ 不是 0 ⇒ 「0/200」不是谓词恒绿，新旧记录之差是真实读数。

### ④ DoD#2（探针只立案不执行）

实跑由**派发链的 worker 会话**发起，⛔ 不是 routine/probe：`.quay/worker-round.jsonl` round 1（`2026-12-30T02:52:56.445Z`）
起本任务即在 `cold_start_inflight`，生产者进程是其 shell 的子进程（日志起于 `02:52:58Z`）；
`plugin/probes/freshness-refresh.md` 的 FILE-ONLY 边界未被越过 —— probe 只产出 finding（`.quay/routine-findings.jsonl`，`runId=freshness-refresh-1798598327959`）。

### ⑤ 观察（不改机制，供后续）

同一 `concept_key` 的 finding 记录共 5 条：`2026-12-11`、`12-14`、`12-17`、`12-23`、`12-30`（本轮）。
即「例程立案 → 派发链重跑产出者」这条链每次都成立，但两次重跑之间没有任何东西在阈值前主动跑产出者，
所以本 subject 约每 3–7 天转一次红。⛔ 本条不作为本任务的修复对象（阈值前自动触发属于另一条机制），
只把复发间隔作为可核事实记在此处。

### ⑥ 收尾 gate 的读数（本 worktree，逐字）

- `bash scripts/test.sh --for-task <id> --allow-thin` ⇒ **exit 0**（日志 `/tmp/scoped-gate-ac203-r2.log`）：
  选择器选中 **0** 个测试文件（`--allow-thin` 允许；本任务无代码改动），静态检查全 PASS ——
  `import-graph` `valueSccs=0 typeSccs=0 reverseEdges=0`、`sh-census` `duplicateCopies=0 symlinkedCopies=61`、
  `tmp-root-telemetry leaked=0`。
- `registry-bare-filename-scan.ts --check --root <worktree>` ⇒ **exit 0**：`PASS … none in dead set (after=15)`。
- `anti-drift-touches-check.ts --task <id> --worktree <worktree> --merge-target develop` ⇒ **exit 0**：
  `0 actual file(s), all within declared Touches`（本任务没有代码改动；`plugin/freshness-producers.json` 保持原样）。
- `worker-driver.ts --write-scoped-gate-cache` 写的是**实际被门测过的那棵树** `dddc49d2d3ac…`（不是写缓存那一刻的 develop）。
  develop 在本轮收尾时已前移 ⇒ fan-in 拿到的缓存键不命中，会**照跑自己的 scoped 门**（fail-closed，⛔ 不拿未测的树冒充已测）。

### ADR-007（暗轴）

- L_G：该轴仍暗,理由:本任务只重跑跨机产出者并把证据落账，不改包依赖方向或模块结构（无新增 import 边、无新抽象）；本 worktree 内没有可支付的 archguard 读数，⛔ 不把「没跑」写成「无 cycle」。
