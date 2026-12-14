---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203
title: "freshness-refresh: Newest carrier record is 2026-12-11T12:00:41Z (age
  60.31h, d=118 of K=200); at the measured worst-hour rate of 54 delivery-face
  commits/h the remaining 82 commit"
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
Newest carrier record is 2026-12-11T12:00:41Z (age 60.31h, d=118 of K=200); at the measured worst-hour rate of 54 delivery-face commits/h the remaining 82 commits (41% of the window) are fewer than the ~126 the tip can consume before a coldstart-face run started now finishes (W=0.34h + I=2h).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797207923149` · ts `2026-12-14T00:25:23.149Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-203`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json:141`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Re-run coldstart-face on host B (yale@orangevps.wan.hwang.men) with --hosts "B C" and --driving-profiles taken verbatim from host B's own ~/quay-driving-profiles.yml; the same 20m36s run also refreshes AC-201/207/232.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-203` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T00:25:23.149Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-203`（routine `freshness-refresh`，runId `freshness-refresh-1797207923149`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203.md`

## Evidence

**处置 = 修掉（⛔ 不是「已注意到」，也⛔ 不是「已有机制在管」归档）。** finding 的 `suggestedAction` 就是
「Re-run coldstart-face on host B with `--hosts "B C"` and `--driving-profiles` taken verbatim from host B's
own `~/quay-driving-profiles.yml`」——本轮由**派发链（本 worker 会话）**按登记面 `producers[].command` 真跑，
B/C 两台各自落账，AC-214 新鲜度判据在 `2026-12-14T02:57:41Z` 的快照上转绿。

### ① 复核：立案读数 → 处置后读数（同一实现）

| 量 | 立案时（快照 `2026-12-14T02:20:17Z`） | 处置后（快照 `2026-12-14T02:57:41Z`） |
|---|---|---|
| AC-203 最新载体记录 | `ts=2026-12-11T12:00:41Z`，`build_sha=cc973f6396a4…` | **`ts=2026-12-14T02:40:06Z`（host C）+ `02:25:34Z`（host B），`build_sha=dbf0892cf4bb…`** |
| `d`（交付面内容距离，`K=200`） | 137 | **3** |
| `margin = K − d` | 63 | **197** |
| `evidence_age_hours` | 62.32 | **0.29** |

独立重算（`delivery_face.command` 的**同一实现**，cwd = 本任务 worktree）：

```
node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
  --delivery-face-distance --from cc973f6396a4fee0512df5a6e131ac3395785c87 --json
→ {"state":"computed","distance":137,"reason":"137 = 127 non-merge commit(s) touching the delivery face
   + 10 merge(s) carrying independent content … over cc973f63…..develop"}
```

**负控制（硬规则 4：判据能取假）**：同一谓词对更旧的证据 sha `665c74b19e1ea64dc3eedcae14c1a704b494c8fe`
干跑 ⇒ `distance=252`（> `K=200` ⇒ 若证据真那么旧，这条判据会红）；两次读数不同且都非 0 ⇒ 它不是恒绿。

判据本体（`goals/AC-214-*.md` 的 `criterion:` 折叠块，`YAML.parseAllDocuments()[0].get("criterion")` 取出后
`bash` 执行，cwd = **主检出** —— 载体是 gitignored 运行产物，只在主检出存在）处置后逐字输出：

```
freshness GOAL-009-AC-201: 3/200 (margin 197)
freshness GOAL-009-AC-232: 3/200 (margin 197)
freshness GOAL-009-AC-205: 3/200 (margin 197)
freshness GOAL-009-AC-207: 3/200 (margin 197)
freshness GOAL-009-AC-203: 3/200 (margin 197)
freshness GOAL-009-AC-238: 81/200 (margin 119)
freshness GOAL-009-AC-239: 81/200 (margin 119)
EXIT=0
```

### ② 前置当场复核（⛔ 不采信上一轮读数）

- **可达性**：`ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'true'` ⇒ rc=0；
  `… yale@ad-arm1.wan.hwang.men 'echo C-PROBE-OK'` ⇒ rc=0 / `C-PROBE-OK`。⛔ 这只证明**可达**
  （`execution_probe` 的 `executable` 含义），不证明可执行 —— 可执行由 ③ 的真跑证明。
- **目标网关认得的 profiles（逐 host 取回，⛔ 不拿上一轮的字节数顶替）**：
  **host B = 7634 字节**、sha256 `2008093f8ddc154d0fe5341f6f1984dd3644d79fec36da797fdaa9116c0b3be0`（内容是
  本仓 `.quay/profiles.yml` 的一个早期副本：`version: 1` + `profiles:` + `roles:`）；
  **host C = 135 字节**、sha256 `777eab79bb555dec9565bc62aa4289d4dc9917eb403f8677fe0655df8480def6`（上一轮那份）。
  两份的 `worker-default` 三元组逐字相同：`launcher: claude-fjdac` / `model: deepseek-v4-pro-anthropic` /
  `auth: token` ⇒ **判别量是三元组，不是字节数/sha**（上一轮把 B 当时的 135 字节写成了常量，已分叉；见 ④）。
  本次以 **host B 的这份文件逐字取回**（`ssh … 'cat ~/quay-driving-profiles.yml'`）作 `--driving-profiles`。

### ③ 真跑（逐字命令 + 两台各自的结果）

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --ac207-e2e --hosts "B C" --force \
  --root /data/home/yale/work/quay --driving-profiles <WT>/.quay/ac203-driving-profiles.yml
```

- **构建**：develop tip `dbf0892cf4bb`；`quay-0.36.0-dev.tgz` / `quay-native-0.36.0-dev.tgz`
  （tgz sha256 `b0bf7bc1cbb07baf00d75d0853234c4bb99d24f223b13d45056b382e371b124b`，在
  `<repo>/.quay/deliver-worktree-dbf0892cf4bb` 的临时分支 worktree 上构建，结束已回收）。
- **host B（orangevps）**：`remote verify rc=0 evidence_lines=10`；`target-profiles: configured
  (launcher=claude-fjdac model=deepseek-v4-pro-anthropic auth=token)`；`E2E_CLOSURE_SELF_EVIDENCED=1`；
  `E2E-PAIR OK host=orangevps roots=/home/yale/quay-verify-coldstart-dbf0892c-root`；`appended=10`；
  `evidence-completeness COMPLETE present=6`。远端 stdout 逐字落在
  `.quay/verify-coldstart-remote-B-dbf0892c.log`。
- **host C（instance-20221019-1509）**：`remote verify rc=0 evidence_lines=9`；同式
  `target-profiles: configured`；`E2E-PAIR OK`；`appended=9`；
  `evidence-completeness PARTIAL present=5 missing=1 list=GOAL-009-AC-205` —— 缺的正是 **AC-205（会话投递）**
  那条腿（C 上没有允许入站的活会话 ⇒ `held`），⛔ **不是本 finding 的主体，也不是「机制坏了」**
  （该前置的处置属 `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205*`）。
  远端日志 `.quay/verify-coldstart-remote-C-dbf0892c.log`。
- **载体新增 19 行**：`.quay/productization-verification.jsonl` 507 → **526** 行；AC-203 两条新记录
  （`:519` host B `ts=2026-12-14T02:25:34Z`，`:520` host C `ts=2026-12-14T02:40:06Z`，`build_sha` 均
  `dbf0892cf4bbea647e8fe893635949f283a50e47`）；AC-201 / AC-207 / AC-232 同轮一并刷新（同一份 `subjects`）。
- ⚠️ **两台远端都以 `VERIFY-RC 1` 收尾（`AC88_VERIFY=fail` / `COLDSTART_LIVE=no`），整轮脚本 exit 2**：
  ⛔ 别读成「没刷新」——隔离副本里没有活的 three-layer 循环（历次运行同形，是数据不是缺陷）；exit 2 = PARTIAL，
  只因 C 缺 AC-205 一条。要读的是 `ac201 record appended` / `E2E_CLOSURE_SELF_EVIDENCED=1` 与载体新增行，
  与登记面前置里写明的读法一致。

### ④ 落地改动（可核）

`plugin/freshness-producers.json` 的 `coldstart-face.preconditions` 新增一条（commit `50fef2251`）：钉住
**判别量 = `worker-default` 的 launcher/model/auth 三元组，而不是字节数/sha**，并记下 2026-12-14 两台实测
（B 7634/`2008093f…`、C 135/`777eab79…`）与本次真跑结果（两台 `configured`；B COMPLETE / C 仅缺 AC-205 腿）。
理由：上一轮把 B **当时**的 135 字节钉成了常量，而本产出者自己会把同一个文件 scp 到 `--hosts` 里的每一台
⇒ 那份的字节数/sha 随上一次 scp 的是谁而变（硬规则 4b：上一轮的代理量，且被本产出者自己改写）。

### ⑤ 复发链的成因（观察，⛔ 不是「已结案」）

`.quay/develop-deliver-state.json` 的 `lastDelivered=78dc4dfe2f5e2917accbbadf4d561da5a7009409` 停在
`2026-09-08T13:47:52Z`；`develop-deliver-tgz.sh --check` 当场判
`{"decision":"deliver","age_seconds":8339701,"max_age":21600}`；本机 `crontab -l` 与
`systemctl --user list-timers --all` **都没有**调用 `develop-deliver-tgz.sh` 的条目（两条均空输出）。
⇒ 该产出者在**本机没有低频自动锚**，只在【被派发链执行】时跑（历史远端日志时刻 `2026-12-07 / 12-08 / 12-11 /
12-14` 与历次立案轮对应）。这就是同一 subject 每约两天复发的成因：证据必然在两次派发之间老化。
⛔ 本条只登记成因并给出可核读数；未新增锚（不在本任务 `## Touches` 内，且锚的选型属 manager 层）。

### ⑥ 复发观测窗（Effect Prediction 的另一半，⛔ 不谎报为已测量）

`.quay/routine-findings.jsonl` 中同 `concept_key` 的记录数 = **2**（立案那条 `finding` + 同轮 `filing-round`，
ts `2026-12-14T00:25:23.149Z`）。处置**之后**该例程跑过一轮：`scan-round` ts `2026-12-14T02:47:10.509Z`、
runId `freshness-refresh-1797216430509` ⇒ **`findings: 0` / `candidates: 0` / `filed: []`**，其自带 note 说明
它读的 margin 快照是 `2026-12-14T02:36:54Z`（已包含 host B `02:25:34Z` 那条 AC-203 记录）⇒ 这一轮没有复发。
⚠️ 覆盖两台的整窗读数要等**下一次**扫描；本任务⛔ 不为此编一个假读数。

### ⑦ ADR-007 暗轴

- L_D import-graph-check: files=686 edges=2074 valueEdges=1905 typeEdges=169 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务分支 tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`；本变更只加一条 JSON 字符串，未新增/移动/删除任何 import 边）
- L_G 该轴仍暗,理由:本次只改 producer 映射的一条前置文本与任务体，未改 packages/ 依赖结构，未运行 archguard 仪器