---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-7391435f
title: "freshness-refresh: margin 106 commits is below the 145 commits the tip
  would advance at the worst observed hourly burst before the next look plus an
  upgrade run finishes; evidence "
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
margin 106 commits is below the 145 commits the tip would advance at the worst observed hourly burst before the next look plus an upgrade run finishes; evidence is already 79.2h old

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796973659691` · ts `2026-12-11T07:20:59.691Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-238`
- 观测符号：`measureDeliveryFaceDistance`、`upgrade-face`
- 涉及文件：
- `plugin/freshness-producers.json:177`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on host B against the aged source work/meta-cc-aged-ac238-copy

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-238` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T07:20:59.691Z

## Disposition

**结论（一句话）**：finding **复核成立**（AC-238 的交付证据确实陈旧，当场复算 `d=103 / margin=97`，载体最新 AC-238 记录 `ts=2026-12-07T23:55:21Z` / `build_sha=665c74b1…`，age≈80.4h）；声明的 remedy 也**真跑了** —— 四道前置当场逐条实测全部成立，但跨机产出者在它自己的**第 1 步（build）** 就 fail-closed 退出，**载体零追加**。失败点已定位为 develop tip 上的一处**真构建缺陷**（⛔ 不是 ssh / 磁盘 / aged-source / profiles），已在本分支修掉并用负控制证明**该门已放行**。⛔ 本轮**没有**刷新 AC-238：产出者构建的是 `refs/heads/develop`（`develop-deliver-tgz.sh:1468`），修复只在本任务分支上，真正的新鲜化必须等本分支落下后重跑 —— 这就是「已有机制在管、失败在哪一步」的逐字版本，⛔ 不是「已注意到」。

### ① 改前读数（判据本体干跑，⛔ 不是引述）

- 载体最新 AC-238 记录（`.quay/productization-verification.jsonl:481`，逐字）：`{"build_sha":"665c74b19e1ea64dc3eedcae14c1a704b494c8fe","ts":"2026-12-07T23:55:21Z","ac":"GOAL-009-AC-238","host":"orangevps","project_root":"/home/yale/quay-verify-upgrade-665c74b1-root",…}`；AC-239 同 ts / 同 build_sha / 同 `project_root`（成对）。
- 快照 `.quay/goal-freshness-margin.json`：`at 2026-12-11T08:04:07Z` 时 `GOAL-009-AC-238` = `{"K":200,"d":100,"margin":100,"evidence_ts":"2026-12-07T23:55:21Z","evidence_age_hours":80.14}`；同一快照在 `08:34:23Z` 重写为 `{"K":200,"d":103,"margin":97,"evidence_ts":"2026-12-07T23:55:21Z","evidence_age_hours":80.65}` —— 与本轮独立干跑（08:27:43Z 的 `distance=103`）**逐字一致**。
- `delivery_face.command` 的**同一实现**当场重算（`2026-12-11T08:27:43Z`）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 665c74b19e1ea64dc3eedcae14c1a704b494c8fe --json
{"state":"computed","distance":103,
 "reason":"103 = 97 non-merge commit(s) touching the delivery face + 6 merge(s) carrying independent content (72 merge(s) proved content-free: tree identical to the parents' clean auto-merge) over 665c74b1…..develop",
 "tip":"fcee91ec71949aa9b96a6155bcc1c8d716be6cc3"}
```

⇒ finding 的四个读数在该轮成立：`margin 106` ⇔ 当时 `d=94`（K=200）；阈值算术可核：**`(0.38 + 2) × 61 = 145.18 ≈ 145`**（W=upgrade-face 的 0.38h 实测、interval=2h、R=最坏小时 61）；`evidence_age_hours 79.2→80.65` 同源。快照 `08:04:07Z d=100` → `08:27:43Z d=103`，**23 分钟 +3 个交付面 commit** —— 这就是 finding 所说的 burst，⛔ 不是估计。
- 分层（硬规则 3b）：AC-238 记录本身**合格**（字段齐全，`runtime_replaced=true` / `taskset_stable=true`）；红的是 **AC-214 的新鲜度窗口**（margin 97，窗口即将被 tip 推进吃掉）。本 finding 的问题是「陈旧」，⛔ 不是「记录不合格」。

### ② remedy 的四道前置：当场逐条实测（⛔ 不引述 preconditions 散文）

| # | 前置 | 实测读数（2026-12-11T08:1xZ） | 判定 |
|---|---|---|---|
| 0 | 本机 → B 的 ssh 授权（BatchMode，无口令回退） | `ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'echo PROBE-OK; hostname; df -h /; …'` ⇒ rc=0 / `PROBE-OK` / `orangevps` | ✅ |
| 1 | aged 源（旧 vendored 布局） | `~/work/meta-cc-aged-ac238-copy/.quay/runtime/bin/` 下 `quay`、`quay-native`、`quay-native.js`、`quay.js` 俱在 | ✅ |
| 2 | 目标机磁盘 | `df -h /` ⇒ `/dev/sda1 96G 85G 12G 89% /`（隔离副本 ~749M ✓） | ✅ |
| 3 | 目标机网关认得的 `--driving-profiles` | 从 B 逐字取回 `~/quay-driving-profiles.yml`（135 bytes）：`launcher: claude-fjdac` / `model: deepseek-v4-pro-anthropic` / `auth: token` | ✅ |

⇒ 四条**全部成立** ⇒ 探针该轮 `remedy_availability=executable` 是**真读数**，失败不在前置面。

### ③ 实跑（跨机，host B）—— 失败在 producer 自己的第 1 步

```
$ bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
    --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
    --root /data/home/yale/work/quay \
    --driving-profiles /tmp/quay-ac238-producer-7391435f/profiles.yml
develop-deliver: develop tip = 9beb8a9869c3 (9beb8a9869c360e3f0f106e58a33288b00bc8954)
develop-deliver: creating build worktree on branch deliver-build-9beb8a9869c3 at develop tip: …/.quay/deliver-worktree-9beb8a9869c3
develop-deliver: package.sh (quay .tgz)...
develop-deliver: BUILD FAILED — see worktree …/.quay/deliver-worktree-9beb8a9869c3
```

- 远端**没有被调用**（失败在本地 build 步骤），`.quay/productization-verification.jsonl` 仍是 **484 行**（跑前跑后逐字相同）⇒ 载体**零追加**。
- 这是 fail-closed 的**正确**形态：⛔「BUILD FAILED」与「记录合格」不同形（硬规则 3b），也没有留下半成品记录。
- 在 `plugin/`、`packages/` 下 `git status --porcelain` 为空 ⇒ 失败没有污染主检出的 tracked 树。
- ⚠️ `--root` 用 `<main-checkout>` 是**映射声明的命令本身**（`plugin/freshness-producers.json` 的 `producers[].command`）且是本条 remedy 的唯一正确读面：要刷新的是**生产载体** `<workspace>/.quay/productization-verification.jsonl`（gitignored 运行时文件，由产出者的 transport 追加），⛔ 不是把文件写进 develop 分支。本轮该写面**实际零写入**（484→484 行，tracked 树干净）。

### ④ 根因（按位置复现 + 负控制）

在同一 develop tip 上，把 `package.sh` 的输出**不重定向**地重跑一次，拿到被 `>/dev/null 2>&1` 吞掉的原因：

```
build-plugin-dist: 1 inlined entry-guard hijack(s) — these modules would run their main() in a bundle
that inlines them (use isDirectEntry(import.meta, undefined, "<name>") …):
  scripts/throughput-ab.ts  <-  scripts/execution-throughput-profile.ts  ::
  isDirectEntry(import.meta.url, process.argv[1], "execution-throughput-profile")
build-plugin-dist failed: Error: inlined entry-guard hijack: refusing to build a bundle that runs the wrong main
```

- 机制：`throughput-ab.ts`（2026-12-11 新落地）静态 import `execution-throughput-profile.ts`；后者的顶层 entry guard 仍用 **文件身份** 拼写（`import.meta.url`）。`build-plugin-dist` 的 `findEntryGuardHijacks` 因此认为 bundle 会跑错 main，**整仓拒绝构建**。⛔ 与本任务改动无关，是 develop tip 上的既有缺陷。
- 谓词复现（1 条，逐字）：

```
$ node -e 'import("./packages/quay/scripts/build-plugin-dist.mjs").then(m=>console.log(JSON.stringify(m.findEntryGuardHijacks("<plugin-root>"))))'
[{"entry":"scripts/throughput-ab.ts","module":"scripts/execution-throughput-profile.ts",
  "condition":"isDirectEntry(import.meta.url, process.argv[1], \"execution-throughput-profile\")"}]
```

- **负控制（证明不是仪器恒红）**：同一命令在**未修改**的 develop tip 上跑 `package.sh` ⇒ `RC=1` 且上面逐字错误；修复后**同一谓词** `findEntryGuardHijacks` ⇒ `[]`，且同一 `package.sh` 不再在该处退出、进入 bundling 阶段（⑤ 末条）。

### ⑤ 修复（本分支提交 `6e9b651fa`）

- `plugin/scripts/execution-throughput-profile.ts:2166`：`isDirectEntry(import.meta.url, …)` → `isDirectEntry(import.meta, …)`（`isDirectEntry` 自 2026-09-13 起就是**按名字**判定，`importMeta` 参数被显式忽略；报错行自己给的修法就是这个形态）。
- **硬规则 5b（同一原则的兄弟实例）**：`grep -rn 'isDirectEntry(import\.meta\.' plugin/scripts/*.ts` ⇒ **2 before / 0 after**；另一处 `plugin/scripts/dispatch-gap-profile.ts:1969`（同一批次的同款拼写，目前不在任何 bundle 闭包里 ⇒ 是潜伏缺陷）同批修掉。
- 修复后仪器读数：`findEntryGuardHijacks(pluginRoot)` ⇒ `[]`；`findUnnamedEntryGuards(pluginRoot)` ⇒ `[]`。
- 两个 CLI 的入口行为未变（仍按 `path.basename(argv[1])` 判定）：`node … execution-throughput-profile.ts` / `dispatch-gap-profile.ts` 各自进入 main 并打印 usage ⇒ 拼写修改不改变运行时语义。
- **修复树上真读到的（不夸大）**：同一 `package.sh` **不再在 hijack 处退出**（`build-fixed2.log` 进到 `Building the plugin's bundled dist entrypoints …`，无 `build-plugin-dist failed` 行）。⚠️ **完整 `package.sh` 在本机当前负载下没有跑完**：bundling 阶段停住（`/proc/<pid>/wchan`=`ep_poll`，2 分钟 0 CPU；单独跑 `build-plugin-dist.mjs` 复现同一停顿，`BPD_EXIT=143` 是我在 900s 前手工终止）—— 这是宿主共享 esbuild 服务的已知停顿，与本缺陷无关。⇒ 本任务**不声称**「完整 `package.sh` RC=0」。可跑的树级构建证据见 Evidence 末两条（本 worktree 上 `ensurePrebuiltDist` 的三条命令真跑通过）。

### ⑥ 处置结论（可核）

1. **finding 复核：成立**（① 四读数逐字复现；快照 08:34:23Z 的 `d=103 / margin=97` 与独立干跑逐字一致；burst 用 23 分钟 +3 commit 直接观测到）。
2. **remedy 失败在 producer 的第 1 步 build**，⛔ 不在前置面（② 四道前置全绿），也⛔ 不是授权回归。
3. **已修掉阻塞**（⑤，含 5b 兄弟实例与修复树上的读数）；落 develop 后，声明命令即可刷新 AC-238/AC-239。
4. **⛔ 本轮未刷新 AC-238**，理由逐字：产出者构建 `refs/heads/develop`，而 worker **不得写 develop**（本任务的分支由 fan-in 合并）。⛔ 也没有采用「构建一个不在 develop 上的 commit 再记成交付证据」这条让数字变绿的旁路 —— `plugin/freshness-producers.json` 的 `_wallclock_measured` 逐字要求 artifact 对应 merged commit（硬规则 4/4c：不给未验证的杠杆）。
5. **重跑命令（unpark，逐字取自映射的 `producers[].command`）**：落 develop 后执行

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
  --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
  --root <main-checkout> \
  --driving-profiles <目标主机网关认得的 profile：本轮的逐字副本见 /tmp/quay-ac238-producer-7391435f/profiles.yml，亦可从 B 的 ~/quay-driving-profiles.yml 取回>
```

6. **`plugin/freshness-producers.json` 逐项复核结论：正确、本轮无需变更** —— upgrade-face 的 `<aged source>`、四道 preconditions、0.38h 的 W 与 `_ac239_refresh_shape` 本轮逐条复跑均成立；本轮失败是一个**仓库构建缺陷**（已修），⛔ 不是该映射的登记错误。按该文件自身的单源原则，⛔ 不把运行史写进去。

### ⑦ 本任务 ⛔ 未做的事（逐条，不以沉默代替）

- ⛔ 未改 `K`、`goals/`、AC-214/AC-238/AC-239 的 criterion、`plugin/probes/freshness-refresh.md` 的阈值。
- ⛔ 未刷新其它主体（AC-201/203/205/207/232）—— 它们同轮另有立案（如 AC-205 `f050d5a5`），不在本任务范围。
- ⛔ 未删/未改载体 `.quay/productization-verification.jsonl` 任何一行（跑前跑后 484 行）。
- ⛔ 未 touch develop、未在 host B 删除任何东西、未跑第二次 producer（第一次就 fail-closed，失败点已定位）。
- ⛔ 未声称完整 `package.sh` 端到端 RC=0 —— 见 ⑤ 末条（只写真读到的：hijack 谓词 `[]` + 构建越过该门 + 本树的 prebuilt-dist 构建通过）。
- **Effect Prediction 的观察项**：本轮未刷新 AC-238 ⇒ 下一轮 freshness-refresh 仍可能以同一 concept_key 复发；那是**预期**观察（陈旧仍在），⛔ 不是本处置失败的证据 —— 复发那一轮可直接执行 ⑥.5 的命令。

## Evidence

- **改前判据**：`/tmp/quay-ac238-producer-7391435f/before-distance.json`（`distance=103`，`state=computed`，`tip=fcee91ec7`）；快照 `.quay/goal-freshness-margin.json` 的 `08:04:07Z` 与 `08:34:23Z` 两份读数逐字见 ①。
- **producer 实跑日志**：`/tmp/quay-ac238-producer-7391435f/run.log`（逐字见 ③；`BUILD FAILED`；载体 484→484 行）。
- **develop tip 的 build 复现（负控制 A）**：`/tmp/quay-ac238-producer-7391435f/build-repro.log`（`RC=1`，逐字 hijack 行见 ④）。
- **修复侧读数（⛔ 不作「完整 build」证据）**：`/tmp/quay-ac238-producer-7391435f/build-fixed2.log`（`package.sh` 越过 hijack 门进入 bundling；本机负载下未跑完）、`/tmp/quay-ac238-producer-7391435f/bpd-direct.log`（单跑 `build-plugin-dist.mjs`，同一停顿，`BPD_EXIT=143` = 手工终止）。
- **本 worktree 的真构建（树级）**：`ensurePrebuiltDist` 的三条命令真跑通过 —— `node packages/quay/scripts/build-dist.mjs` / `node packages/quay-native/scripts/build-dist.mjs` / `bash plugin/scripts/sync-vendor.sh --sync-dist`；产物 `packages/quay/dist/quay.js`（2,954,505 B）、`packages/quay-native/dist/quay-native.js`（1,649,571 B）与 `plugin/vendor/*` 镜像。scoped 门读到 `prebuilt-dist source=unknown fresh`。
- **门读数**：`bash scripts/test.sh --for-task <id> --allow-thin` ⇒ `SCOPED_EXIT=0`（两次：`scoped-gate.log` / `scoped-gate2.log`）；`worker-driver --verify-run` ⇒ `{"exitCode":0,"classification":"green","mustFix":[]}`；`--verify-rerun`（无 verify-state ⇒ 退回同一 scoped 门）⇒ `exitCode:0`。
- **仪器读数**：`findEntryGuardHijacks` / `findUnnamedEntryGuards` 在修复后均为 `[]`；`grep -rn 'isDirectEntry(import\.meta\.' plugin/scripts/*.ts` = 0。
- **前置面**：ssh 探针、B 的 `df -h /`、aged 源 `runtime/bin` 列表、B 的 `~/quay-driving-profiles.yml`（逐字见 ②）。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-238`（routine `freshness-refresh`，runId `freshness-refresh-1796973659691`）所描述的问题被复核并处置 —— 复核 = ① 四读数逐字复现（`d=103 / margin=97`、`evidence_ts=2026-12-07T23:55:21Z`、age 80.65h、阈值 `(0.38+2)×61=145.18`）；处置 = ② 四道前置逐条实测（全成立）→ ③ 用映射声明的命令**真跑**跨机产出者（失败在 build，载体零追加）→ ④ 按位置定位根因 → ⑤ 修掉阻塞并证明该门已放行。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **失败在 producer 的第 1 步 build**（③ 逐字），根因 = `build-plugin-dist` 的 inlined entry-guard hijack（④ 逐字 JSON）；**已修**（⑤，`6e9b651fa`，含 5b 兄弟实例；完整 package.sh 未跑完的保留声明见 ⑤ 末条与 ⑦）；重跑命令在 ⑥.5，落 develop 后即可刷新 AC-238/AC-239。

## DoD
- [x] 上面的判据实跑通过 —— AC-214 判据本体在改前干跑一次（①，`distance=103`，并与生产快照 `08:34:23Z` 逐字一致）；remedy 用映射声明的命令真跑一次（③，失败步逐字记录）；修复用**同一** `package.sh` 在修复前后各跑一次（④ 负控制 A 与 ⑤ 的修复树读数），并以本 worktree 的三条 prebuilt-dist 构建命令作为树级构建证据。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 产出者由**派发链（本 worker）**执行；探针该轮逐字 `remedy_availability.status=executable`，其职责止于立案。

## Dark axis (ADR-007)
- L_D import-graph-check: files=673 edges=1982 valueSccs=0 typeSccs=0 reverseEdges=0（本任务分支 tip `6e9b651fa` 上实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`verdict.ok=true`；本变更只改两处 entry-guard 拼写，未新增任何 import 边）

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/dispatch-gap-profile.ts`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-7391435f.md`
