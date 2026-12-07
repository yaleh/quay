---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-4e5274e4
title: "freshness-refresh: AC-205's record is 846.5h old (margin 16) and its ⑦
  leg's session precondition looks satisfiable right now: host B has one live
  claude pid 763977 started with --"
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
AC-205's record is 846.5h old (margin 16) and its ⑦ leg's session precondition looks satisfiable right now: host B has one live claude pid 763977 started with --permission-mode bypassPermissions, so unlike earlier rounds a re-run may actually append a record.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796596957910` · ts `2026-12-06T22:42:37.910Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`measureDeliveryFaceDistance`、`session-delivery`、`find_ac205_target_session`、`develop-deliver-tgz.sh`
- 涉及文件：
- `.quay/goal-freshness-margin.json:1`
- `plugin/freshness-producers.json:172`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run session-delivery (same command as coldstart-face) from a host authorized to B and C; verify the ⑦ leg's hold-precheck on B before concluding the refresh landed

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `GOAL-009-AC-205` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-06T22:42:37.910Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-205`（routine `freshness-refresh`，runId `freshness-refresh-1796596957910`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-4e5274e4.md`

## Evidence

**处置 = 修掉（⛔ 不是「已注意到」）。** 本轮与 finding 一致的新事实：host B 的活会话 pid 763977 的 argv 带 `--permission-mode bypassPermissions`（hold-precheck 的直接量命中）⇒ ⑦ 腿可投递 ⇒ 真跑产出者后载体新增 AC-205 记录、判据转绿。

### ① 立案读数复核（⛔ 不引述上一轮）

- `.quay/goal-freshness-margin.json`（at `2026-12-07T04:16:30Z`）：`GOAL-009-AC-205: d=219, margin=-19, evidence_age_hours=852.3, evidence_ts=2026-11-01T15:58:05Z`。
- `delivery_face.command` 的**同一实现**独立重算（cwd = 本任务 worktree）：
  `node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts --delivery-face-distance --from e823c014ccce21afb344df1f4ca0f438a2f6386f --json`
  ⇒ `{"state":"computed","distance":222,"tip":"b631829480cc..."}` ⇒ 与快照同形、且 develop 此刻已再前进（读时 d=222 / margin=−22）。
- 最新 AC-205 载体记录仍为 `.quay/productization-verification.jsonl:429`（`ts 2026-11-01T15:58:05Z` / `build_sha e823c014…`）。

### ② 前置当场复核（⛔ 不采信上一轮；与 finding 的 suggestedAction 同源）

| 前置 | 当场读数（2026-12-07T04:3xZ） | 判定 |
|---|---|---|
| 本机 → B / C 的 ssh（BatchMode，无口令回退） | `ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'echo B-OK'` rc=0；`… yale@ad-arm1.wan.hwang.men 'echo C-OK'` rc=0 | ✅ |
| B 活会话（⑦ `find_ac205_target_session` 的同一活性谓词） | `~/.claude/sessions/763977.json` ⇒ `procStart=229694393` == `/proc/763977/stat` 第 22 字段；socket `/run/user/1000/cc-socks/763977.sock` 与 `763977.*.key` 都在；argv 逐字 `claude --model deepseek-v4-flash --permission-mode bypassPermissions --prompt-suggestions false` | ✅ `hold-precheck=direct`（命中 argv 面 `permissions.defaultMode=bypassPermissions`） |
| C 活会话 | 唯一活会话 pid 3801624（cwd=/home/yale/work/archguard）两键皆无 | ✅ 预期 `will-hold`（可区分三态，不是缺陷） |
| `--driving-profiles` | 从 B 的 `~/quay-driving-profiles.yml` 逐字取回（135 字节：launcher `claude-fjdac` / model `deepseek-v4-pro-anthropic` / auth `token`） | ✅ |

### ③ 真跑（逐字命令 + 结局）

登记面 `plugin/freshness-producers.json` 的 `session-delivery` 与 `coldstart-face` 共用同一条命令（`_same_run_as` 指针）。本轮执行：

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --hosts "B C" --force \
  --root /data/home/yale/work/quay \
  --driving-profiles <worktree>/.quay/target-profiles.yml
```

⛔ 本轮**未带** `--ac207-e2e`：那是 AC-207 的腿；AC-205 由**无条件**的 `--ac205-session` 腿产出（`develop-deliver-tgz.sh:1646` 逐字 `--ac205-session${ac207_extra}`）。首跑（带该腿）实测远端 target 的 `driver start` 被 `refusing start; … tracked files or index contain uncommitted changes` 安全闸拒绝（`driver status` 两次 `driver_pid:null / alive:0`），e2e 进入 3600s 空轮询（与 AC-205 无关，且把一次运行拖到 >1h）。去掉该腿不改变 ⑦ 腿的任何输入。

develop tip = `26d11cfb9586287b38b46ecdf6297ac9f85ac351`（首跑 `b631829480cc…` 在两次运行之间被 driver 推进）。

**B 腿 ⑦ 段逐字**（`.quay/verify-coldstart-remote-B-26d11cfb.log:51-57`）：

```
target: pid=763977 sessionId=d3b9862e-2933-4508-9c57-cb68eba1114e (name from registry)
shipped_from_installed_artifact=1 transcript_confirmed=1 evaluated=1 host=orangevps
delivery_outcome=delivered hold_precheck=direct send_rc=0
ac205 record written → /home/yale/quay-verify-coldstart-evidence-26d11cfb.jsonl
```

⇒ finding 明确要求「先验 ⑦ 腿的 hold-precheck」：当场 `hold_precheck=direct`，结局 `delivered`。

**C 腿 ⑦ 段逐字**（`.quay/verify-coldstart-remote-C-26d11cfb.log:55-57`）：

```
delivery_outcome=held hold_precheck=will-hold send_rc=0
held_record: {"type":"system","subtype":"informational","content":"Held peer message — … set \"crossSessionInbound\" to \"accept\".", …}
```

⇒ C 是 `held`，⛔ 不是 `no-target` / `send-failed`；`held ≠ delivered`，三态不同形，是判据在工作（C 的会话属别的项目、两键皆无）。

**transcript 侧外部可核（⛔ 不采信 send 退出码）**：probe 文本 `ac205-probe-1796622595-1005092` 在 B 的目标会话 transcript `~/.claude/projects/-home-yale-work-lan/d3b9862e-….jsonl` 里命中 5 次。

### ④ 载体落账（真实生产载体）

`.quay/productization-verification.jsonl:451` 新增：

```json
{"build_sha":"26d11cfb9586287b38b46ecdf6297ac9f85ac351","ts":"2026-12-07T05:49:40Z","ac":"GOAL-009-AC-205","host":"orangevps","shipped_from_installed_artifact":true,"transcript_confirmed":true}
```

本地 transport：B `appended=9` + C `appended=8`（444 → 461 行）；B 的 `evidence-completeness COMPLETE present=6`，C `PARTIAL missing=GOAL-009-AC-205`（C 的 `held` ⇒ 无记录，可区分结局）。

### ⑤ 改后读数（同一判据、同一 cwd = 主检出）

`goals/AC-214-*.md` 的 `criterion` 逐字执行 ⇒

```
freshness GOAL-009-AC-205: 0/200 (margin 200)
```

（同轮其余主体：AC-201/203/232 = 0/200；AC-238 = 12/200；AC-207 = 229/200、AC-239 = 234/200 仍红 —— 它们是**别的主体**，由各自的 producer/任务处置，⛔ 不计入本任务。整体 EXIT=1 由那两条决定。）

`delivery_face.command` 同一实现对**新证据 sha** 干跑 ⇒ `{"state":"computed","distance":0,"tip":"26d11cfb9586287b38b46ecdf6297ac9f85ac351"}`。**负控制**：同一谓词对本轮旧证据 `e823c014…` 干跑 ⇒ `distance=222` ≫ 0 ⇒ 该谓词能取假、不是恒绿。

⇒ AC-205：`d 222 → 0`，`margin −22 → 200`，`evidence_age_hours 852.3 → ~0`，判据单主体行由红转绿。

### ⑥ 5b 扫描 / 本任务 ⛔ 未做的事

- 5b：`grep -c '"id": "session-delivery"' plugin/freshness-producers.json` ⇒ **1**（只有一条 producer 条目持有 AC-205；同命令的 `coldstart-face` 条目由 `_same_run_as` 指针指向它，⛔ 不是第二份真相源）。
- ⛔ 未改 `plugin/freshness-producers.json`：`command` / `subjects` / `preconditions` 本轮实跑逐条复核均成立；把运行史写进该文件违反其单源原则（与 2026-11-01 轮同结论）。
- ⛔ 未改 K、`goals/`、AC-214/AC-205 的 criterion 或探针阈值。
- ⛔ 未删改载体 `.quay/productization-verification.jsonl` 的任何既有行（只由 transport 追加：444 → 461）。
- ⛔ 未在 B/C 上手工删除或修改任何配置/会话设置。
- ⚠️ 首跑（带 `--ac207-e2e`）被 1800s 背景时限截断、transport 之前即终止；其远端残留进程已确认退出，第二次运行自行 `rm -rf $ROOT` 重建，未复用首跑状态。首跑期间曾用 B 上**旧安装物** `quay/0.7.0-dev` 的 `send-to-session.js --pid 763977 --precheck` 复核前置 —— 该旧版没有 `--precheck` 参数，忽略后按普通发送执行了一次（probe 文本 `ac205-probe-1796618442-927883`，同一目标会话 transcript）；本轮 AC-205 记录来自**新安装物**的 ⑦ 腿，⛔ 不采信那次发送。

- 该轴仍暗,理由：本任务只跑跨机产出者刷新 AC-205 并追加 gitignored 运行产物载体，未改 packages/ 依赖结构、未新增/移动/删除模块或 import 边，L_D/L_G 结构读数不因本轮变化。

## Blocker

**2026-12-07T06:01:24.306Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-4e5274e4.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-4e5274e4 -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
