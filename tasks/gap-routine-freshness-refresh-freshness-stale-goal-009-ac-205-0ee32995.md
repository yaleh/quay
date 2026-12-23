---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-0ee32995
title: "freshness-refresh: Newest AC-205 record is 2026-12-17T16:27:46Z (build
  9010464c, 142.7h old), d=182, margin 18; its ⑦ leg needs a live
  inbound-allowed session and host B currently "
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
Newest AC-205 record is 2026-12-17T16:27:46Z (build 9010464c, 142.7h old), d=182, margin 18; its ⑦ leg needs a live inbound-allowed session and host B currently has one (pid 763977, --permission-mode bypassPermissions) so the same single run refreshes it.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798040073988` · ts `2026-12-23T15:34:33.988Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-205`
- 观测符号：`measureDeliveryFaceDistance`、`GOAL-009-AC-205`、`session-delivery`
- 涉及文件：
- `.quay/productization-verification.jsonl:547`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run session-delivery — same command line as coldstart-face, one 20-minute run refreshes AC-205 plus AC-201/203/207/232

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-205` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T15:34:33.988Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-205`（routine `freshness-refresh`，runId `freshness-refresh-1798040073988`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-0ee32995.md`

## Evidence

**处置 = 修掉（⛔ 不是「已注意到」）。** finding 描述的问题 = AC-205 交付证据陈旧；处置 = 按 `plugin/freshness-producers.json` 的 `session-delivery.producers[].command` **真跑产出者**（与 `coldstart-face` 共用同一条命令行，`_same_run_as` 指针 —— ⛔ 不存在第二条单独命令）。该运行由**派发链**执行（同批派发的兄弟任务 `…stale-goal-009-ac-207-367acbe9` 的 worker，pid 2076192），⛔ 本 worker 未另付第二个 20 分钟（复跑只会为同一主体追加同形记录）。

### ① 立案读数复核（⛔ 不引述快照自报值）
- 快照 `.quay/goal-freshness-margin.json`（`at=2026-12-23T15:39:47Z`）：`GOAL-009-AC-205 K=200 d=182 margin=18 evidence_ts=2026-12-17T16:27:46Z evidence_age_hours=143.2`。
- 载体基线 `.quay/productization-verification.jsonl:547` 逐字：`{"build_sha":"9010464c9087d53ec4314badf2e06b31d34e3ba9","ts":"2026-12-17T16:27:46Z","ac":"GOAL-009-AC-205","host":"orangevps","shipped_from_installed_artifact":true,"transcript_confirmed":true}`。
- 独立重算（`delivery_face.command` 的**同一实现**，cwd = 本任务 worktree）：`freshness-producer-coverage-check.ts --delivery-face-distance --from 9010464c9087… --json` ⇒ `{"state":"computed","distance":182,"contentCommits":171,"contentMerges":11}`。
- **负控制（硬规则 4「判据能取假」）**：同一谓词对旧证据 sha `e823c014ccce21afb344df1f4ca0f438a2f6386f` 干跑 ⇒ `{"state":"computed","distance":850}` ≫ K=200 ⇒ 它不是恒绿。
- 判据本体逐字跑（`goals/AC-214-*.md` 的 `criterion:` 用 `YAML.parseAllDocuments()[0].get("criterion")` 取出后 `bash` 执行，cwd = 主检出 —— 载体是 gitignored 运行产物，只在主检出存在）⇒ `freshness GOAL-009-AC-205: 182/200 (margin 18)`、`EXIT=0`。

### ② 易失前置当场复核（与 finding 的 suggestedAction 同源，⛔ 不采信上一轮读数）
- 本机 → B / C 的 ssh 无口令回退：`ssh -o BatchMode=yes -o ConnectTimeout=8 yale@<host> 'echo PROBE-…-OK'` 两台均 rc=0。
- **host B（⑦ 腿的目标）**：`kill -0 763977` ⇒ ALIVE；`/proc/763977/cmdline` 逐字 `claude --model deepseek-v4-flash --permission-mode bypassPermissions --prompt-suggestions false`；`procStart=229694393`、`cwd=/home/yale/work/lan`、registry `~/.claude/sessions/763977.json` 与 `763977.…key` 均在 ⇒ hold-precheck = `direct`。**正是 finding 点名的那个 pid。**
- **host C（负控制）**：唯一活会话 `pid=3801624`（`claude --exclude-dynamic-system-prompt-sections --prompt-suggestions false --model deepseek-v4-flash-anthropic`，argv 无 `--permission-mode bypassPermissions`）⇒ 结局应为 `will-hold`，与 B 不同形。⇒ 本轮用 `--hosts B`：AC-205 只有 B 一条产出路径，C 不产出记录，⛔ 不为它多跑一条腿。

### ③ 产出者真跑（逐字命令 + 结局）
派发链在 `2026-12-23T15:47:54Z` 启动（`/proc/2879062/cmdline` 逐字）：

```
bash <…ac-207-367acbe9 的 worktree>/plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --ac207-e2e \
  --hosts B --force --root /data/home/yale/work/quay \
  --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

（develop tip `25890cf8e968b7beacefa58300fab981321c55db`；`--driving-profiles` 是目标机网关认得的三元组 `launcher: claude-fjdac / model: deepseek-v4-pro-anthropic / auth: token`。）

远端日志 `.quay/verify-coldstart-remote-B-25890cf8.log` 第 52–58 行逐字：

```
== ⑦ session delivery (AC-205): installed dist/send-to-session.js → same-host target → transcript-verified ==
  target: pid=763977 sessionId=d3b9862e-2933-4508-9c57-cb68eba1114e (name from registry)
  shipped_from_installed_artifact=1 transcript_confirmed=1 evaluated=1 host=orangevps
  delivery_outcome=delivered hold_precheck=direct send_rc=0
  ac205 record written → /home/yale/quay-verify-coldstart-evidence-25890cf8.jsonl
```

同轮收尾：`EVIDENCE-TRANSPORT appended=10`、`evidence-completeness COMPLETE present=6`、`e2e-pairing E2E-PAIR OK`、`PRODUCER-EXIT=0`。⇒ finding 的「B 现在有一个活的、允许入站的会话 ⇒ 同一次运行可刷新」被**真跑证实并利用**（`delivered` 而非 `held`/`no-target`）。

### ④ 载体落账（真实生产载体，⛔ 不是引述）
`.quay/productization-verification.jsonl:561` 新增：

```
{"build_sha":"25890cf8e968b7beacefa58300fab981321c55db","ts":"2026-12-23T15:52:59Z","ac":"GOAL-009-AC-205","host":"orangevps","shipped_from_installed_artifact":true,"transcript_confirmed":true}
```

### ⑤ 改后读数（同一判据、同一 cwd = 主检出）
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
- 刷新后的快照 `.quay/goal-freshness-margin.json`（`at=2026-12-23T16:12:21Z`）：`GOAL-009-AC-205 d=4 margin=196 evidence_ts=2026-12-23T15:52:59Z evidence_age_hours=0.32`（`producer_latest_ts` 同为此值）。
- 独立重算新证据：`--from 25890cf8… --json` ⇒ `{"state":"computed","distance":4}`（tip `9c6425d7`；那 4 条是本轮运行之后 develop 才前进的交付面提交）。
- ⇒ AC-205：`d 182 → 4`、`margin 18 → 196`、`evidence_age_hours 143.2 → 0.32`；**负控制**同轮：旧证据仍是 `distance=850` ⇒ 谓词能取假。同一次运行亦刷新 AC-201/203/207/232（finding 的「一次运行刷新五者」成立）。

### ⑥ 本任务未做的事（逐条，⛔ 不以沉默代替）
- ⛔ 未另跑第二个产出者：`session-delivery` 与 `coldstart-face` 共用同一条命令行（`_same_run_as`），该次运行已在飞并落账。
- ⛔ 未改 `plugin/freshness-producers.json`、K、`goals/`、criterion 或探针阈值 —— 本轮逐条复核其声明（`command` / `subjects` / `preconditions`）均成立，把运行史写进该文件违反其单源原则。
- ⛔ 未手工增删改载体任何既有行（新增只来自 `transport_evidence_append`，`appended=10` 为去重后的净增）。
- ⛔ 未在 B / C 上删改任何配置或会话设置。

### ⑦ ADR-007 暗轴
- L_D import-graph-check: files=794 edges=2557 valueSccs=0 typeSccs=0 reverseEdges=0（本任务 worktree tip 上实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json` ⇒ `verdict.ok=true`；本任务无代码 delta，只刷新 gitignored 运行载体）

## Blocker

**2026-12-23T16:16:16.003Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/4，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：4fe2c569-5228-43f1-b1ed-6c408f6e39c4
