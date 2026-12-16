---
id: gap-routine-freshness-refresh-stale-goal-009-ac-239-upgrade-face
title: "freshness-refresh: same run as AC-238 (no separate command exists:
  --ac239-e2e only writes a record inside --verify-upgrade), margin 26 against a
  26.18-commit threshold, evidence 8"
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
same run as AC-238 (no separate command exists: --ac239-e2e only writes a record inside --verify-upgrade), margin 26 against a 26.18-commit threshold, evidence 85.14h old and a PARTIAL --verify-upgrade run refreshes AC-238 while leaving AC-239 on the old reading.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797407347812` · ts `2026-12-16T07:49:07.812Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|stale-goal-009-ac-239-upgrade-face`
- 观测符号：`upgrade-face`、`_ac239_refresh_shape`、`check_upgrade_pairing`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl:526`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face with BOTH --verify-upgrade and --ac239-e2e on --hosts B; read a PARTIAL rc=2 as 'AC-239 not refreshed', not as 'did not run'.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|stale-goal-009-ac-239-upgrade-face` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T07:49:07.812Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `stale-goal-009-ac-239-upgrade-face`（routine `freshness-refresh`，runId `freshness-refresh-1797407347812`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

**处置 = 真跑产出者 `upgrade-face`（`--verify-upgrade` + `--ac239-e2e`，一次运行同时刷新 AC-238 与 AC-239），本次是一条完整 UPGRADE-PAIR（`VERIFY-RC 0`），⛔ 不是 PARTIAL、⛔ 不是「已注意到」。**

### ① 立案读数复核（预跑，独立重算，⛔ 不采信 finding 自报值）

| 量 | finding 自报 | 本任务当场实测 |
|---|---|---|
| AC-239 最新载体记录 | （未自报） | `.quay/productization-verification.jsonl` 第 505 行：`ts=2026-12-12T10:31:44Z` / `build_sha=ea28153b0c1a…` / `project_root=/home/yale/quay-verify-upgrade-ea28153b-root` |
| AC-238 / AC-239 记录数（跑前） | — | **19 / 13**（同一 `project_root`、同一 `ts` ⇒ 「same run」） |
| 载体行数 / md5（跑前） | — | `526` 行 / `67df08b0f0f0a0daa38db18e45e0d528` |
| 判据现读（AC-214 criterion 原样跑，cwd=主检出） | margin 26 @ 07:49Z | `freshness GOAL-009-AC-238: 176/200 (margin 24)` / `freshness GOAL-009-AC-239: 176/200 (margin 24)`，`EXIT=0` |

⇒ finding 的「margin 26」是 `07:49:07Z` 那一刻的读数；`07:56Z` 的 `.quay/goal-freshness-margin.json` 记 `d=176/margin=24`，本次实测同为 24 —— 窗口在立案后继续收窄（方向与 finding 同向），⛔ 不是误报。

### ② 处置动作：真跑产出者（命令逐字，`--root` = 主检出，载体只在主检出存在）

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
  --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
  --root /data/home/yale/work/quay \
  --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

前置当场复核（⛔ 不引述上一轮读数）：

- 0 号前置（到 B 的 ssh）：`ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'echo PROBE-OK; df -h /'` ⇒ `PROBE-OK`，`/dev/sda1 96G 88G 8.9G 91% /`，rc=0；
- `--driving-profiles`（目标主机网关认得的 profile）：本机 `quay-driving-profiles-target.yml` 的 md5 `8a6d84b0340331ef930ac87be4de686b` 与 B 上 `~/quay-driving-profiles.yml` **逐字节相同**（⇒ 推送不改目标配置）；B 上 `claude-fjdac -p "reply with exactly: MODEL-OK" --model deepseek-v4-pro-anthropic` ⇒ `MODEL-OK`，rc=0（`unrecognized_model` 只是 SDK 非致命装饰警告）；
- aged 源：`/home/yale/work/meta-cc-aged-ac238-copy` 749M，`.quay/runtime/bin` 在；
- 本次 build：develop tip `31f7979e8275b097c598d769a673ef8283cd1da7` ⇒ `quay-0.38.0-dev.tgz` + `quay-native-0.38.0-dev.tgz`，build_date `2026-12-16T15:59:37+08:00`。

远端逐字（`.quay/verify-upgrade-remote-B-31f7979e.log`）：

```
AC238_EVALUATED=1
AC239_EVALUATED=1
AC239_TASK_ID=ac239-subagent-session-id-scan AC239_TASK_CREATED=1 AC239_DRIVERS_STARTED=1
AC239_PROFILES_STATUS=configured
AC239_TOOLCHAIN_STATUS=resolved
AC239_BASELINE_STATUS=compatible
AC239_TASK_STATUS=done AC239_COMMIT_SHA=5c176cce6d71 AC239_GATE_EVENTS=159 AC239_PRODUCED_BY_DRIVER=1
AC239_WRITTEN_THIS_RUN=1 AC239_WRITTEN_ROOT=/home/yale/quay-verify-upgrade-31f7979e-root
VERIFY-RC 0
```

本地判定逐字：

```
EVIDENCE-TRANSPORT appended=4
evidence-completeness COMPLETE present=2
upgrade-pairing UPGRADE-PAIR OK host=orangevps roots=/home/yale/quay-verify-upgrade-31f7979e-root
--verify-upgrade OK — GOAL-009-AC-238 record transported into .quay/productization-verification.jsonl
```

### ③ 结果：载体新增**两条同源**记录（⛔ 不是只刷 AC-238 而把 AC-239 留在旧读数）

跑后：载体 `530` 行（+4：ac89 / ac201 / ac238 / ac239），md5 `c028b8b49def92ff1fb9c437939917bc`；AC-238 **19→20**，AC-239 **13→14**。

```
AC-238  ts=2026-12-16T08:03:31Z build_sha=31f7979e… project_root=/home/yale/quay-verify-upgrade-31f7979e-root
        pre_upgrade_task_count=103 post_upgrade_task_count=103 pre_upgrade_runtime_age_days=117.377
        runtime_replaced=true task_list_ok=true upgrade_init_rc=0 isolated_copy=true taskset_stable=true
AC-239  ts=2026-12-16T08:03:31Z build_sha=31f7979e… project_root=/home/yale/quay-verify-upgrade-31f7979e-root
        task_id=ac239-subagent-session-id-scan task_status=done gate_events=159 produced_by_driver=true
        commit_sha=5c176cce6d7174e752d5e95ea77e05cdc0dd6d35（worker 在升级后的副本里真改的 8 个 Go 测试文件）
```

⇒ 同一 `ts` / 同一 `build_sha` / 同一 `project_root`；`same project_root=True`、`same build_sha=True`、`same ts=True`（逐项断言，⛔ 不只看「两行都在」）。finding 的「same run as AC-238」在本轮**实测复现**，且这次是**成功方向**——两个主体一起被刷新。

### ④ 判据复核：两个主体一起离开立案窗口

同一条 AC-214 criterion 原样重跑（cwd=主检出）：

```
freshness GOAL-009-AC-238: 2/200 (margin 198)
freshness GOAL-009-AC-239: 2/200 (margin 198)
EXIT=0
```

`.quay/goal-freshness-margin.json`（`at=2026-12-16T08:48:27Z`）：两主体均 `d=2 / margin=198 / evidence_age_hours=0.75`。

⇒ margin **24 → 198**，远高于 finding 引用的 `26.18` 立案阈值 ⇒ 下一轮 freshness-refresh 不应以同一 `concept_key` 复发（**Effect Prediction 的前置读数**；⛔ 本任务不把它冒充成「已在下一轮验证」）。

### ⑤ requested action 的读法条款按机械负控可核：「PARTIAL rc=2 = AC-239 未刷新，⛔ 不是没跑」

本次是完整 pair ⇒ PARTIAL 未被生产触发，因此用产出者**自带**的 hermetic 负控取这条读法（夹具在 `/tmp`，⛔ 未碰真实载体）：

```
$ bash plugin/scripts/develop-deliver-tgz.sh --selfcheck-upgrade-pairing
positive                      → rc=0 UPGRADE-PAIR OK
ac239-only (no same-root A238) → rc=2 PARTIAL UPGRADE_PAIR_MISSING=1 AC238_roots=[] AC239_roots=['/home/verify/up-root']
different-roots               → rc=2 PARTIAL
not-produced-by-driver        → rc=2 PARTIAL
empty-evidence                → rc=1 NOT-EVALUATED
wiring(in-verify_upgrade_mode) call=1 partial=1_on_exit2=1 gated_by_ac239_e2e=1 (expect 1/1/1)
PASS
```

⇒ 三值可区分（0 合格 / 2 PARTIAL / 1 NOT-EVALUATED，硬规则 3b 守住），且 `partial=1_on_exit2=1` 证明**函数返回 2 时确有人记 PARTIAL** —— 即「读到 PARTIAL 就说明这次跑了、只是 AC-239 没刷新」有机械依据，⛔ 不是一句提醒。

### ⑥ 未做 / 边界（⛔ 不以沉默代替）

- ⛔ **未改 `plugin/freshness-producers.json`**（Touches 里那一行）：逐项复核——`command` 已同时带 `--verify-upgrade` 与 `--ac239-e2e`；`_ac239_refresh_shape`(ii) 已写明「落账发生在判定之前 ⇒ PARTIAL = AC-239 未刷新，⛔ 不是『没跑』」；`_wallclock_measured` 已是实测值。本次没有新的机制事实可加，⛔ 也不把运行史写进该文件（其头部单源原则）。
- ⛔ 未改任何 `packages/` 代码、未改 K、未改 criterion/expect、未删载体记录、未动 ssh/磁盘等跨机前置（本次逐条当场复核均通过）。
- ⛔ 未另跑一遍「AC-239 专用」命令（不存在；且同一次运行对两个主体都生效，见 ③）。

- 该轴仍暗,理由:本任务无 packages/ 代码改动，只真跑产出者以刷新载体记录；L_D/L_G 结构读数不随本次变更移动

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-stale-goal-009-ac-239-upgrade-face.md`