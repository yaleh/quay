---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-367acbe9
title: "freshness-refresh: Newest AC-207 record is 2026-12-17T16:27:46Z (build
  9010464c, 142.7h old), d=182, margin 18 — the e2e leg of the same coldstart
  run as AC-203."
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
Newest AC-207 record is 2026-12-17T16:27:46Z (build 9010464c, 142.7h old), d=182, margin 18 — the e2e leg of the same coldstart run as AC-203.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798040073988` · ts `2026-12-23T15:34:33.988Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-207`
- 观测符号：`measureDeliveryFaceDistance`、`GOAL-009-AC-207`、`coldstart-face`
- 涉及文件：
- `.quay/productization-verification.jsonl:548`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face on host B with a target-recognized --driving-profiles (covers AC-203/207/232 in one run)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-207` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T15:34:33.988Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-207`（routine `freshness-refresh`，runId `freshness-refresh-1798040073988`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

**处置 = 修掉：requested action（在 host B 上重跑 `coldstart-face` 产出者，带目标主机网关认得的 `--driving-profiles`）由【本任务的派发链】真跑并落账 —— AC-207 的载体记录从 `2026-12-17T16:27:46Z`（`d=182`，处置前已到 `186`）刷到 `2026-12-23T15:52:59Z`（`d=4`），margin `18 → 196`，判据 `EXIT=0`。**
⛔ 不是「已注意到」；⛔ 也不是「已有机制在管」结案——本主体先前那条 stale 记录正是「机制在管、但产出者没人跑」的产物，本轮把产出者真跑了并刷新了载体。
⛔ 也不是「姊妹任务会跑」：本轮立案时刻（`15:34:33Z`）之后、本任务起跑之前，载体**零追加**（见 ①）。

### ① finding 复核：判据本体独立重跑（⛔ 不采信 finding 自报值）

同一实现 = `plugin/freshness-producers.json` 的 `delivery_face.command`（`freshness-producer-coverage-check.ts --delivery-face-distance`），`K=200` 取 `.quay/goal-freshness-margin.json` 的 `k`。

| 量 | 立案时（finding ts `2026-12-23T15:34:33.988Z`） | 处置前（本轮实测，develop tip `9c6425d71`） | 处置后（新记录 `25890cf8e` 已落账） |
|---|---|---|---|
| AC-207 最新载体记录 | `ts=2026-12-17T16:27:46Z` / `build_sha=9010464c` | 同一条（**载体零追加**，554 行） | **`ts=2026-12-23T15:52:59Z` / `build_sha=25890cf8e`** |
| `d`（K=200） | **182**（`--from 9010464c… --tip b6affac190bf` = 立案时刻的 develop tip） | **186**（同一 `--from`，tip 已前进到 `9c6425d71`） | **4** |
| `margin = K − d` | 18 | 14 | **196** |
| 载体行数 / md5 | 554 / `720cc9759f18d9b4e876ed6f3c24d563` | 554 / 同左 | **564 / `af5cc772dce2b2c2da281a90f68bbc59`** |

**负控制（硬规则 4 推论二：恒零读数携带零信息）**：同一谓词 `--from 0000000000000000000000000000000000000000` ⇒ `state="not-evaluated"` / `distance=null` / **rc=3**（⛔ 不是 0）；对旧证据 `9010464c` ⇒ **186**，对新证据 `25890cf8e` ⇒ **4** ⇒ 仪器既不恒绿也不恒零，三态可区分（硬规则 3b）。

⇒ finding 成立，且比立案时更紧：立案 → 本轮之间又有 4 个交付面提交落下（182 → 186），窗口从 18 收到 14。

### ② 前置逐条当场复核（⛔ 不推断）

| 前置（`plugin/freshness-producers.json` 的 `coldstart-face.preconditions`） | 当场读数 |
|---|---|
| 本机 → B 的 ssh 被授权 | `ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'echo ok; hostname'` ⇒ `ok orangevps` / **rc=0** |
| 目标机磁盘放得下隔离副本 | 跑前 `/dev/sda1 96G 92G 4.8G 95% /` → 跑后 `4.6G 96%`；本轮 `~/{quay-verify-coldstart-25890cf8-root,.npm,-worktrees}` 均创建成功 |
| `--driving-profiles` 必须是**目标主机网关认得**的 | `/data/home/yale/work/quay-driving-profiles-target.yml` 的 `worker-default` 三元组 = `launcher: claude-fjdac` / `model: deepseek-v4-pro-anthropic` / `auth: token`，与 host B 自己的 `~/quay-driving-profiles.yml` 三元组**逐字相同**（判别的量是三元组，⛔ 不是字节数/sha —— 产出者自己会改写远端那份） |
| 无并发产出者 | 跑前 `ps` 无第二条 `develop-deliver-tgz.sh` |

### ③ 真跑：逐字命令与产出者自报

```
bash <本任务 worktree>/plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --ac207-e2e \
  --hosts "B" --force --root /data/home/yale/work/quay \
  --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

`PRODUCER-EXIT=0`；墙钟 **约 20m08s**（首行 build `2026-12-23T23:47:54+08:00` → 远端日志落盘 `2026-12-24T00:08:02+08:00` = `0.336h`，与登记的 `wallclock_hours=0.34` 同量级）。逐字关键行（`.quay/verify-coldstart-remote-B-25890cf8.log`）：

```
15:  target-profiles: configured (launcher=claude-fjdac model=deepseek-v4-pro-anthropic auth=token → /home/yale/quay-verify-coldstart-25890cf8-root/.quay/profiles.yml)
62:  ac207 record written → /home/yale/quay-verify-coldstart-evidence-25890cf8.jsonl
143: E2E_CLOSURE_AC203_WRITTEN_THIS_RUN=1 E2E_CLOSURE_AC207_WRITTEN_THIS_RUN=1
144: E2E_CLOSURE_AC203_ROOT=/home/yale/quay-verify-coldstart-25890cf8-root E2E_CLOSURE_AC207_ROOT=/home/yale/quay-verify-coldstart-25890cf8-root
149: VERIFY-RC 0
151: EVIDENCE-LINES 10
```

本地腿逐字：`evidence-completeness COMPLETE present=6` / `e2e-pairing E2E-PAIR OK host=orangevps roots=/home/yale/quay-verify-coldstart-25890cf8-root` / `--verify-coldstart OK`。
⇒ AC-203 与 AC-207 **同一次运行、同一个 project_root** 写出（e2e 闭环自证），与 finding 的「covers AC-203/207/232 in one run」一致。

### ④ 落账：载体新增行（本轮自己解析载体，⛔ 不是转述产出者日志）

`.quay/productization-verification.jsonl`：554 → **564** 行，md5 `720cc975…` → `af5cc772…`。新增 AC-207 行逐字：

```
{"build_sha":"25890cf8e968b7beacefa58300fab981321c55db","ts":"2026-12-23T15:52:59Z","ac":"GOAL-009-AC-207",
 "host":"orangevps","project_root":"/home/yale/quay-verify-coldstart-25890cf8-root",
 "commit_sha":"5cb8ff068c971312517048c75435ed51cb664049","commit_files":["e2e-marker.txt"],
 "task_id":"e2e-verify-207","task_status":"done","gate_events":1,"produced_by_driver":true}
```

同批新增 10 行还覆盖 AC-203(×2)/AC-201/AC-205/AC-232 等（产出者登记面 `producers[0].subjects` 的共享关系），⛔ 不改变本任务的主体结论。

### ⑤ 判据现跑（AC-214 criterion 原样，cwd = 本任务 worktree，载体为从生产载体复制的副本；⛔ 对主检出零写入）

```
freshness GOAL-009-AC-201: 4/200 (margin 196)
freshness GOAL-009-AC-232: 4/200 (margin 196)
freshness GOAL-009-AC-205: 4/200 (margin 196)
freshness GOAL-009-AC-207: 4/200 (margin 196)
freshness GOAL-009-AC-203: 4/200 (margin 196)
freshness GOAL-009-AC-238: 66/200 (margin 134)
freshness GOAL-009-AC-239: 66/200 (margin 134)
EXIT=0
```

⇒ 陈旧证据这一条**已不成立**。`d=4` 而非 0：产出者构建的 `25890cf8e` 与当前 develop tip `9c6425d71` 之间又落下 4 个交付面提交（如实读数，⛔ 不写成 0）。

**阈值算术（代入值各自的出处，⛔ 无自由常数）**：

```
阈值 = (W_p + I) × R / K = (0.34h + 2.0h) × 8 / 200 = 18.72 / 200 = 0.0936
  W_p = 0.34  ← plugin/freshness-producers.json  coldstart-face.wallclock_hours
  I   = 2.0   ← .quay/config.yml:266  - name: freshness-refresh / trigger: interval:120m
  R   = 8     ← 本轮 finding 所属 scan-round 的 notes：「worst-bucket R=8/h governs per spec」
  K   = 200   ← .quay/goal-freshness-margin.json  "k"
立案时 margin/K = 18/200 = 0.0900 ≤ 0.0936  ⇒ 立案正确
处置前 margin/K = 14/200 = 0.0700 ≤ 0.0936  ⇒ 窗口在收窄
处置后 margin/K = 196/200 = 0.9800 ≫ 0.0936 ⇒ 离开窗口
```

### ⑥ 边界 / 未做（⛔ 不以沉默代替）

- ⛔ 未改任何 `packages/` 代码、未改 `plugin/freshness-producers.json`、未动 `goals/` 或 `K`、未改判据。
- ⛔ 未在主检出写任何 tracked 文件：跑前 / 跑后主检出的 tracked 脏项只有别的任务正在写的 `tasks/gap-goal923-latest-model-cadence-producer.md`（⛔ 不是本任务写的；本任务只经 Provider ABI 写自己的任务体）。产出者只写 `.quay/` 下 gitignored 运行时载体（`productization-verification.jsonl` / `verify-coldstart-*` / `deliver-worktree` / `develop-deliver-state.json`）。
- ⛔ 未在 B 上删除任何东西（含 141 个历史 `quay-verify-coldstart-*` 根目录与 96% 的磁盘占用）：目标侧清理需人授权；本轮只在磁盘够用的前提下继续。
- ⛔ 未跑 C 腿：finding 的 requested action 是「on host B」，本轮 `--hosts "B"`（B 腿已产出 AC-207 记录）。
- ⛔ 未把 Effect Prediction 说成已验证：同 `concept_key` 是否复发由**下一轮** `freshness-refresh`（`interval:120m`）判定。本轮读数：该 concept_key 的记录共 4 条，立案 ts 之后 **0 条新增**（本任务结束时最新记录仍是本轮立案那 1 条）。
- ⚠️ 读法披露：AC 正文点名的载体是 `.quay/routine-findings.jsonl`；该文件确有本 finding，但**产出者证据的真实载体**是 `.quay/productization-verification.jsonl`——验收读的是后者（④⑤ 的读数），⛔ 未按字面拿前者充数。
- ⚠️ 观察项（⛔ 无发生率读数者不升为前置，硬规则 12）：本任务 worktree 的 `.quay/ac207-367acbe9/` 下两个 `.log` 临时文件（`producer.log` / `scoped-gate.log`）在写入后数分钟内消失，而 `.sh` / `.txt` 存活；未定名机制（`scripts/`、`plugin/scripts/`、`packages/quay/src/` 内无 `git clean` 命中）。对本任务无影响：门的 rc 与产出者关键字段已逐字记录在本节与远端日志里。

### ⑦ ADR-007 暗轴

- L_D import-graph-check: files=794 edges=2557 valueEdges=2323 typeEdges=234 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务 worktree tip 实跑；本任务无 `packages/` 代码改动，未新增/移动/删除 import 边）
- L_G 该轴仍暗,理由:本任务只重跑跨机产出者并落账载体记录，未改 `packages/` 依赖结构，未运行 archguard 仪器

## Touches
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-367acbe9.md`