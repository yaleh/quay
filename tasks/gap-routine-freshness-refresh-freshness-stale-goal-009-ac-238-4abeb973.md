---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-4abeb973
title: "freshness-refresh: AC-238 is the tightest subject: d=189/200 (margin 11,
  847.7h old) and the upgrade face is the slowest producer, so its remaining
  window is the smallest fraction "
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
AC-238 is the tightest subject: d=189/200 (margin 11, 847.7h old) and the upgrade face is the slowest producer, so its remaining window is the smallest fraction of any tracked subject.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796596957910` · ts `2026-12-06T22:42:37.910Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`measureDeliveryFaceDistance`、`upgrade-face`、`verify_upgrade_mode`、`develop-deliver-tgz.sh`
- 涉及文件：
- `.quay/goal-freshness-margin.json:1`
- `plugin/freshness-producers.json:192`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face from this host (ssh to B rc=0) with --upgrade-source work/meta-cc-aged-ac238-copy (present on B, 14G free) and --driving-profiles for the target gateway

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `GOAL-009-AC-238` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-06T22:42:37.910Z
- observed: 未成立，且这是**设计内**的 —— 「证据按交付面距离老化」本身就是本判据要测的量：2026-11-01 那次 remedy 把 margin 刷到 195，35 天后按同一 K=200 规则重新出窗（期间 `producer_latest_ts` 停在 `2026-11-01T16:13:19Z`，无任何产出者运行）。⇒ 本任务的处置是**再刷新一次**，⛔ 不是把 K 调大、⛔ 也不是把判据改掉。

## Disposition

**结论（一句话）**：remedy **真跑了**，本 finding 的主体 `GOAL-009-AC-238` 已刷新 —— 交付面距离 `d=222/200 (margin -22)` → `d=2/200 (margin 198)`，载体新增一条 `build_sha=4eb7eeee…` 的合格记录。同一次运行的 **AC-239 腿没有产出记录**，失败步骤已定位并逐字记录在 ⑤（⛔ 不写成「已修好」，也不写成「已注意到」）。

### ① 改前读数（同一判据本体独立重算，⛔ 不是引述 finding）

```
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 2a70808c1b2ab30b332b4071d246d4222f12e4b8 --json
{"state":"computed","distance":222,"contentCommits":205,"contentMerges":17,
 "bookkeepingMerges":154,"tip":"4eb7eeee6e4501abb73eb1bed111ea5b05fd8ae5", ...}
```

- `.quay/goal-freshness-margin.json`（`at 2026-12-07T03:46:13Z`）：`GOAL-009-AC-238` `d=219 / margin=-19 / evidence_ts=2026-11-01T14:42:45Z / evidence_age_hours=853.05`。
- ⇒ finding 的 `d=189`（`ts 2026-12-06T22:42:37Z`）在本任务执行那一刻已老化到 **222** —— 同一条方向、同一实现，只是又过了 5 小时。⛔ 不是 finding 写错了数，而是它写下的那一刻到现在窗口又缩了 33 个交付面提交。

### ② remedy 的四条前置：当场逐条实测（2026-12-07T03:59Z，⛔ 不引述 preconditions 散文）

| # | 前置 | 实测读数 | 判定 |
|---|---|---|---|
| 0 | 本机 → B 的 ssh（BatchMode，无口令回退） | `ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'echo PROBE-OK; hostname; df -h /'` ⇒ rc=0 / `PROBE-OK` / `orangevps` | ✅ |
| 1 | 目标机磁盘 | `df -h /` ⇒ `/dev/sda1 96G 82G 14G 86% /`（14G free） | ✅ |
| 2 | aged 源（旧 vendored 布局） | `~/work/meta-cc-aged-ac238-copy/.quay/runtime/bin/` 下 `quay` `quay-native` `quay-native.js` `quay.js` 俱在；`du -sh` = 749M | ✅ |
| 3 | 目标主机网关认得的 `--driving-profiles` | **在 B 上**跑 `claude-fjdac -p "reply with exactly: MODEL-OK" --model deepseek-v4-pro-anthropic` ⇒ stdout `MODEL-OK` / rc=0（另有非致命 `[claude-code:unrecognized_model]` 装饰，与既有注记同形） | ✅ |

- 本地 profiles 载体（本次实际推给 B 的那份，`/tmp/ac238-producer-4abeb973/profiles.yml`）：`worker-default: {launcher: claude-fjdac, model: deepseek-v4-pro-anthropic, auth: token}` —— 与 B 上 `~/quay-driving-profiles.yml` 逐字一致（上一轮成功运行留下的那份；本轮只重建同名内容，⛔ 不引入新模型名）。

### ③ 实跑（跨机，host B）—— 逐字命令与读数

```
$ bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
    --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
    --root /data/home/yale/work/quay \
    --driving-profiles /tmp/ac238-producer-4abeb973/profiles.yml

develop-deliver: develop tip = 4eb7eeee6e45 (4eb7eeee6e4501abb73eb1bed111ea5b05fd8ae5)
  → .quay/deliver-worktree-4eb7eeee6e45/packages/quay/quay-0.32.0-dev.tgz
  → .quay/deliver-worktree-4eb7eeee6e45/packages/quay-native/quay-native-0.32.0-dev.tgz
develop-deliver: B (orangevps.wan.hwang.men) remote stdout persisted → .quay/verify-upgrade-remote-B-4eb7eeee.log (rc=0)
EVIDENCE-TRANSPORT appended=3 carrier=.quay/productization-verification.jsonl
develop-deliver: evidence-completeness PARTIAL present=1 missing=1 list=GOAL-009-AC-239
develop-deliver: --verify-upgrade ... NOT-EVALUATED (declared ac set [GOAL-009-AC-238 GOAL-009-AC-239] not fully present)
PRODUCER_RC=2
```

- **`--root` 指向主检出**是有意的：载体 `.quay/productization-verification.jsonl` 是 AC-214 判据（以工作区根为 cwd 运行）读的**生产载体**，且它在 `.gitignore:528`；写进任务 worktree 只会变成一份判据读不到的夹具（硬规则 4 推论三：只能被夹具满足的判据不是测量）。
- 远端 ⑦（升级动作）逐字：`isolated copy: /home/yale/work/meta-cc-aged-ac238-copy -> /home/yale/quay-verify-upgrade-4eb7eeee-root (source opened read-only, never written)`；`upgrade action: shipped quay-init (config-preserving branch) rc=0`；`post: tasks=103 taskset_stable=1 runtime_replaced=1`；`ac238 record written → …/quay-verify-upgrade-evidence-4eb7eeee.jsonl`；`VERIFY-RC 0`。
- 载体新增 3 行（`ts 2026-12-07T04:04:33Z`，总行数 441 → 444）：`GOAL-009-AC-238`（`build_sha=4eb7eeee6e45…`、`project_root=/home/yale/quay-verify-upgrade-4eb7eeee-root`、`runtime_replaced=true`、`taskset_stable=true`、`isolated_copy=true`、`upgrade_init_rc=0`）、`AC88`、以及按设计一并刷新的 `GOAL-009-AC-201`（同 `build_sha`）。

### ④ 改后读数（判据本体，同一 cwd，政策级 `bash ac214-criterion.sh`）

```
freshness GOAL-009-AC-201: 2/200 (margin 198)
freshness GOAL-009-AC-232: 219/200 (margin -19)
freshness GOAL-009-AC-205: 219/200 (margin -19)
freshness GOAL-009-AC-207: 219/200 (margin -19)
freshness GOAL-009-AC-203: 219/200 (margin -19)
freshness GOAL-009-AC-238: 2/200 (margin 198)
freshness GOAL-009-AC-239: 224/200 (margin -24)
CRITERION_EXIT=1
```

- `GOAL-009-AC-238`：**222/200 (margin -22) → 2/200 (margin 198)**；`GOAL-009-AC-201` 由本次运行按设计一并刷新（219 → 2）。
- `.quay/goal-freshness-margin.json`（`at 2026-12-07T04:09:03Z`）：AC-238 `{"d":2,"margin":198,"evidence_ts":"2026-12-07T04:04:33Z","evidence_age_hours":0.07}`；`producer_latest_ts` 由 `2026-11-01T16:13:19Z` 前移到 `2026-12-07T04:04:33Z`。
- ⚠️ **判据整体仍 EXIT 1**，且这是**如实**的：其余五条主体（AC-203/205/207/232/239）本轮未刷新（各自有同轮立案/升级，见 ⑤），⛔ 本任务不把它们算作已修。

### ⑤ AC-239 腿失败在哪一步（⛔ 不修，如实记）

同一次运行的 ⑦b 腿（AC-239）**没有写出记录**，逐字：

```
[⑦b] target-profiles: configured (launcher=claude-fjdac model=deepseek-v4-pro-anthropic)
[⑦b] go toolchain: /home/yale/go-sdk/bin (go version go1.24.4 linux/amd64)
[⑦b] landing-baseline pre-flight: state=compatible ...
[⑦b] real defect-fix task created in the upgraded project: ac239-subagent-session-id-scan
[⑦b] driver start: promotion rc=1 worker rc=1 started=0
[⑦b] poll finished: task_status=todo (poll window 120s)
AC239_EVALUATED=1 ... AC239_DRIVERS_STARTED=0 ... AC239_PRODUCED_BY_DRIVER=0
AC239_WRITTEN_THIS_RUN=0
```

失败步骤**当场复现并定位**（不是猜测）：在 B 的升级副本上逐字重放 `driver start --kind promotion` ⇒

```
quay driver: refusing start; shared fast safety check blocked activation:
  - tracked files or index contain uncommitted changes
```

同一副本 `git status --porcelain` 的 tracked 变更：`M .gitignore` / `M .quay/config.yml` / `M .quay/gate-events.jsonl` / `M .quay/profiles.yml` —— 即 `quay-init` 升级本身留下的未提交 tracked 变更，正好撞上 driver 的快速激活安全检查（「主检出、无 tracked 修改」）。⇒ **已有机制在管**：AC-239 主体在本轮已被例程升级到 human-visible 通道（`.quay/routine-findings.jsonl` 同 runId 的 `filing-round` 逐字 `blocked-repeat: subject:GOAL-009-AC-239 is already escalated to the human-visible ch…`），本任务不重复立案、也不在这一轮顺手改 driver 安全检查（那会移动一条对全部 driver 生效的判据，超出本 finding 的主体）。

### ⑥ 本任务 ⛔ 未做的事（逐条，不以沉默代替）

- ⛔ 未改 `K`、未改 `goals/`、未改 AC-214/AC-238/AC-239 的 criterion 或 expect、未改探针阈值。
- ⛔ 未动其它五条主体的新鲜度 —— AC-203/205/207/232/239 的读数见 ④，是**别的** subject 的老化。
- ⛔ 未改 `plugin/freshness-producers.json`：本轮逐项复核四条前置（②）后结论仍是「准确、无需变更」；运行史⛔ 不写进该文件（它自己的头注释把它定为单一真相源）。
- ⛔ 未删/未改载体既有行（只由 `transport_evidence_append` 追加 3 行）。
- ⛔ 未再跑第二次 producer；未在 host B 上删除任何东西（`~/quay-verify-upgrade-4eb7eeee*` 是本次运行自己的产物）。

- L_G：该轴仍暗,理由:本次只跑跨机产出者并刷新生产载体，未改 packages/ 依赖结构，未运行 archguard 仪器

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-238`（routine `freshness-refresh`，runId `freshness-refresh-1796596957910`）所描述的问题被复核并处置 —— 复核 = ① 改前读数用同一实现独立重算（`distance=222`），与 margin snapthot 的 `d=219` 同向、与 finding 的 `d=189` 同一老化曲线；处置 = ② 四条前置当场逐条实测（全成立）→ ③ 用 `plugin/freshness-producers.json` 声明的命令**真跑**一次跨机产出者（`EVIDENCE-TRANSPORT appended=3` / `AC238 record written` / 远端 `VERIFY-RC 0`）→ ④ 改后判据 `d=2 / margin=198`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **AC-238 已修掉**（⑤ 前的 ④：`d=222→2`，`margin -22→198`，载体新增 `build_sha=4eb7eeee…` 的合格记录）；**同一次运行的 AC-239 腿未修**，失败步骤当场定位并逐字记录（⑤：`driver start` 被升级副本自身的未提交 tracked 变更挡住；该主体已由例程升级到 human-visible 通道）。

## DoD
- [x] 上面的判据实跑通过 —— 改前读数（①）与改后读数（④）各取一次真实读数；remedy 用声明的命令真跑一次（③），远端 `VERIFY-RC 0`、载体 `appended=3`；AC-214 判据整体 `EXIT 1` 是因为**其它**五条主体仍陈旧（④ 逐条列出），⛔ 不把它读成「本主体未刷新」。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 产出者由**派发链**（本 worker）执行；探针该轮逐字 `remedy_availability.status=executable`（`execution-probe 'host-b-ssh' succeeded`），其职责止于立案。

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-4abeb973.md`