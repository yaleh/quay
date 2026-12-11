---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-201-6c7fd635
title: "freshness-refresh: margin 106 commits is below the 143 commits the tip
  would advance at the worst observed hourly burst before the next look plus a
  coldstart run finishes; evidence"
status: ready
labels:
  - gap
  - routine-filed
  - freshness-refresh
parent: null
children: []
extra: {}
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
---
## Finding
margin 106 commits is below the 143 commits the tip would advance at the worst observed hourly burst before the next look plus a coldstart run finishes; evidence is already 79.2h old

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796973659691` · ts `2026-12-11T07:20:59.691Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-201`
- 观测符号：`measureDeliveryFaceDistance`、`coldstart-face`
- 涉及文件：
- `plugin/freshness-producers.json:141`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face on hosts B and C with a --driving-profiles model the target gateways accept

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-201` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T07:20:59.691Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-201`（routine `freshness-refresh`，runId `freshness-refresh-1796973659691`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-201-6c7fd635.md`

## Evidence

**处置 = 修掉（⛔ 不是「已注意到」，也⛔ 不是「已有机制在管」归档）。** finding 的 `suggestedAction` 就是「re-run coldstart-face on hosts B and C with a --driving-profiles model the target gateways accept」——本轮由**派发链（本 worker 会话）**按登记面 `producers[].command` 真跑，B/C 两台各自落账，AC-214 判据在 `2026-12-11T12:39:58Z` 的快照上转绿。

### ① 复核：立案读数 → 处置后读数（同一实现）

| 量 | 立案时（finding ts `2026-12-11T07:20:59.691Z`；快照 `11:12:03Z`） | 处置后（快照 `at=2026-12-11T12:39:58Z`） |
|---|---|---|
| AC-201 最新载体记录 | `ts=2026-12-07T23:55:21Z`，`build_sha=665c74b1…`（age 79.2h / 83.28h） | **`ts=2026-12-11T12:00:41Z`（host C）+ `ts=2026-12-11T11:23:52Z`（host B），`build_sha=cc973f6396a4…`** |
| `d`（交付面内容距离，`K=200`） | 106（立案）/ 115（`11:12:03Z` 快照） | **12** |
| `margin = K − d` | 106 / 85 | **188** |
| `evidence_age_hours` | 79.2 / 83.28 | **0.65** |

独立重算（`delivery_face.command` 的**同一实现**，cwd = 本任务 worktree，改动前）：

```
node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
  --delivery-face-distance --from 665c74b19e1ea64dc3eedcae14c1a704b494c8fe --json
→ {"state":"computed","distance":115,"contentCommits":109,"contentMerges":6,
   "bookkeepingMerges":95,"tip":"cc973f6396a4fee0512df5a6e131ac3395785c87"}
```

**负控制（硬规则 4「判据能取假」）**：同一谓词对旧证据 sha `c80040ad49b335df44269ac07ea829d2a3511843` 干跑 ⇒ `{"state":"computed","distance":1369,…}` ≫ K=200 ⇒ 它不是恒绿。

判据本体（`goals/AC-214-*.md` 的 `criterion:` 折叠块，`YAML.parseAllDocuments()[0].get("criterion")` 取出后 `bash` 执行，cwd = **主检出** —— 载体是 gitignored 运行产物，只在主检出存在）处置后逐字输出：

```
freshness GOAL-009-AC-201: 12/200 (margin 188)
freshness GOAL-009-AC-232: 12/200 (margin 188)
freshness GOAL-009-AC-205: 12/200 (margin 188)
freshness GOAL-009-AC-207: 12/200 (margin 188)
freshness GOAL-009-AC-203: 12/200 (margin 188)
freshness GOAL-009-AC-238: 127/200 (margin 73)
freshness GOAL-009-AC-239: 127/200 (margin 73)
EXIT=0
```

### ② 前置当场复核（⛔ 不采信上一轮读数）

- **可达性**：`ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'echo B-PROBE-OK; df -h /'` ⇒ rc=0 / `B-PROBE-OK` / `/dev/sda1 96G 85G 12G 89%`；`… yale@ad-arm1.wan.hwang.men` ⇒ rc=0 / `/dev/sda1 45G 31G 15G 69%`。⛔ 这只证明**可达**（`execution_probe` 的 `executable` 含义），不证明可执行。
- **目标网关认得的 profiles**：`ssh … yale@orangevps.wan.hwang.men 'sha256sum ~/quay-driving-profiles.yml'` ⇒ 135 字节，sha256 `777eab79bb555dec9565bc62aa4289d4dc9917eb403f8677fe0655df8480def6`，内容逐字 `launcher: claude-fjdac` / `model: deepseek-v4-pro-anthropic` / `auth: token`。本仓 `.quay/profiles.yml` 的 `worker-default.model` 是 `v4pro-anthropic`（驱动主机 127.0.0.1 网关专属）⇒ ⛔ 不能用它顶替。逐字取回：`ssh … 'cat ~/quay-driving-profiles.yml' > <WT>/.quay/ac201-driving-profiles.yml`（续做轮复核：本地副本 135 字节、`sha256sum` = 上值，与远端一致）。

### ③ 真跑（逐字命令 + 两台各自的结果）

命令（登记面 `coldstart-face.command` 的本机执行形式；远端 stdout 逐字落在主检出 `.quay/verify-coldstart-remote-B-cc973f63.log`（`evidence_lines=10`）与 `…-C-cc973f63.log`（`evidence_lines=9`），两份尾部都含 `ac201 record appended`。⚠️ 续做轮复核时**本地包装层没有留下 `ac201-producer-run.log`**（`<WT>/.quay/ac201-producer-run.log` 不存在）⇒ 此处不引用它，也⛔ 不补造一份；可核的直接量是那两份远端日志与载体新增行）：

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --ac207-e2e --hosts "B C" --force \
  --root /data/home/yale/work/quay --driving-profiles <WT>/.quay/ac201-driving-profiles.yml
```

- **构建**：develop tip `cc973f6396a4…`；两个 .tgz `quay-0.35.0-dev.tgz`（sha256 `802583739a99724417dc05e18e8d5bae20be86cf68f5add0b72a6908c579410f`）/ `quay-native-0.35.0-dev.tgz`，在 `<repo>/.quay/deliver-worktree-cc973f6396a4` 的临时分支 worktree 上构建（结束已回收）。
- **host B（orangevps）**：`remote verify rc=0 evidence_lines=10`；`target-profiles: configured (launcher=claude-fjdac model=deepseek-v4-pro-anthropic auth=token)`；`E2E_CLOSURE_SELF_EVIDENCED=1` / `E2E-PAIR OK host=orangevps roots=/home/yale/quay-verify-coldstart-cc973f63-root`；AC-207 腿 `task_status=done commit_sha=d4be9d81b345 commit_files=["e2e-marker.txt"] gate_events=2 produced_by_driver=1`；`EVIDENCE-TRANSPORT appended=10` / `evidence-completeness COMPLETE present=6`。
- **host C（instance-20221019-1509）**：`remote verify rc=0 evidence_lines=9`；同式 `target-profiles: configured`；`E2E_CLOSURE_SELF_EVIDENCED=1` / `E2E-PAIR OK`；`appended=9` / `evidence-completeness PARTIAL present=5 missing=1 list=GOAL-009-AC-205` —— 缺的正是 **AC-205（会话投递）**，其直接量 `delivery_outcome=held hold_precheck=will-hold send_rc=0`（C 上没有允许入站的活会话）⇒ ⛔ **不是本 finding 的主体，也不是「机制坏了」**；该前置的处置属 `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-f050d5a5`。
- **载体新增 19 行**（`.quay/productization-verification.jsonl:485-503`）；AC-201 两条：`ts=2026-12-11T11:23:52Z`（host B，其所在 9 行块含 AC-205 ⇒ 与 B 的 `COMPLETE present=6` 对应）与 `ts=2026-12-11T12:00:41Z`（host C，其块无 AC-205 ⇒ 与 C 的 `missing=GOAL-009-AC-205` 对应），`build_sha` 均 `cc973f6396a4fee0512df5a6e131ac3395785c87`。
- ⚠️ **两次远端都以 `VERIFY-RC 1` 收尾 —— ⛔ 别读成「没刷新」**：`AC88_VERIFY=fail` / `COLDSTART_LIVE=no`（隔离副本里没有活的 three-layer 循环；历次运行同形，是数据不是缺陷）。要读的是 `ac201 record appended`、`E2E_CLOSURE_SELF_EVIDENCED=1` 与载体新增行。整轮脚本退出码 = PARTIAL（只因 C 少 AC-205 一条，见上）。

### ④ 落地改动（可核）

`plugin/freshness-producers.json` 的 `coldstart-face.preconditions` 新增一条 dated 条目（commit `5bfb7339a`）——**钉住那个 profiles 文件在哪**（B 的 `~/quay-driving-profiles.yml`：135 字节 / sha256 / 内容逐字）、取回命令、B 与 C 两台实测都接受、以及 `VERIFY-RC 1 ≠ 没刷新` 的正确读法。理由：finding 的 `suggestedAction` 只写「换一个认得的 model」而**没说那个文件在哪**，不钉住则下一轮立案仍要现场猜一遍（这正是同一 subject 反复立案的代价面）。

### ⑤ ADR-007 暗轴

- L_D import-graph-check: files=674 edges=1989 valueSccs=0 typeSccs=0 reverseEdges=0（本任务分支 tip `5bfb7339a` 上实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`verdict.ok=true`；本变更只加一条 JSON 字符串，未新增/移动/删除任何 import 边）
- L_G 该轴仍暗,理由:本次只改 producer 映射的一条前置文本与任务体，未改 packages/ 依赖结构，未运行 archguard 仪器

### ⑥ 续做轮复核（2026-12-11T13:05Z）—— ⛔ 不采信上一轮读数，五条逐条重取

上一轮以 `exited-not-landed` 收尾（原因写的是「AC 未全勾 checked 0/4」）——那是 fan-in 侧**读到了任务分支上尚未带上 tick 的任务体**，不是判据没过（主检出 `author` 上四条全勾，见 `## AC`/`## DoD`）。本续做轮不改判断，只把五条直接量当场重取一遍：

1. **交付面距离（同一实现，cwd = 本任务 worktree）**
   `node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts --delivery-face-distance --from cc973f6396a4fee0512df5a6e131ac3395785c87 --json`
   ⇒ `{"state":"computed","distance":12,"contentCommits":10,"contentMerges":2,"bookkeepingMerges":14,"tip":"2aca39ba38e1…"}` ⇒ `margin = 200 − 12 = 188`。
2. **负控制（硬规则 4：判据能取假）** 同一谓词对**处置前最后一次**证据 sha `665c74b19e1ea64dc3eedcae14c1a704b494c8fe` 干跑 ⇒ `distance=127 / contentCommits=119 / contentMerges=8` ≫ 12 ⇒ ⛔ 不是恒绿；且这次读数是在**更晚的 develop tip**（`2aca39ba`）上取的，与 ① 里 `11:12:03Z` 的 115 不可直接相减（tip 不同），⛔ 不据此声称「距离在涨」。
3. **判据本体逐字再跑**：`goals/AC-214-交付证据必须新鲜-*.md` 的 `criterion`（`YAML.parseAllDocuments()[0].get("criterion")` 取出后 `bash`，cwd = 主检出）⇒ 七行与上一轮逐字同形（`AC-201/203/205/207/232: 12/200 (margin 188)`、`AC-238/239: 127/200 (margin 73)`），`EXIT=0`。
4. **登记面完整性**：`freshness-producer-coverage-check.ts --json` ⇒ `evaluated:true ok:true`，7 observed / 7 registered / margin 快照 7 主体（`findings: []`）。
5. **复发观测窗（Effect Prediction 的另一半，⛔ 不谎报为已测量）**：`.quay/routine-findings.jsonl` 中同 concept_key 记录数 **12**，最新两条仍是立案那次（`finding` + `filing-round`，ts `2026-12-11T07:20:59.691Z`）；`freshness-refresh` 的最后一条记录是 `2026-12-11T09:39:13.498Z` 的 `scan-round`（`findings:0 filed:[]`，**早于** `11:23:52Z/12:00:41Z` 的处置刷新）⇒ 「修复后同 concept_key 复发数 = 0」目前是 **尚未产生观测窗口**，不是一条已测读数；下一次该例程扫描才会把它变成可测，本任务⛔ 不为此编一个假读数。

**L_D 重跑**（分支 tip，本变更只加一条 JSON 字符串，未新增/移动/删除任何 import 边）：`import-graph-check.ts --json` ⇒ `files=674 edges=1989 valueEdges=1820 typeEdges=169 valueSccs=0 typeSccs=0 reverseEdges=0`、`verdict.ok=true`。


## Blocker

**2026-12-11T12:43:13.353Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/4，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：5602cbf2-e39c-418a-be3a-f90c323fc73e
