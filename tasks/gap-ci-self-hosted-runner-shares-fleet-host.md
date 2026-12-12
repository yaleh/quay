---
id: gap-ci-self-hosted-runner-shares-fleet-host
title: self-hosted CI runner 与 quay fleet 同机跑同一 repo 的 suite（第 4 个并发源）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
---
## Finding

**实测（2026-11-06，同一台 128 vCPU / 246 GB 共享机）**：`gh-runner-quay.service`（`yaleh/quay` 的 Ephemeral GitHub Actions self-hosted runner）与 quay driver fleet **跑在同一台宿主上**。`/proc` 里能看到一个 docker scope（`/system.slice/docker-…scope`）在跑

```text
/_work/quay/quay/scripts/test.sh --static-checks-doc
/_work/quay/quay/plugin/scripts/full-suite-runner.ts
```

且与本地 fleet 的套件**并发**进行，占用 **3.9–5.7 核**（uid 0 / 容器 cgroup），某次采样里同时有 **19 个 `node --test` worker**。

关键点：这是套件并发的**第四个独立来源**，而 per-repo 的 suite 锁（`suite-lock-slots.ts`）**看不见它** —— 不同的 checkout、不同的 cgroup，锁根本没在同一个作用域里。于是即使前三个来源（工作区自身的套件、宿主的多个项目根、driver 的 tick 派生）都被约束住，CI 仍会在同一台机器上无上限地再开一组。

> 判读：这是「**有并发源不在任何预算之内**」的形态，而不是「CI 配置错了」。它不会自己变红：没有任何读数会因为第 4 个并发源而失败，只有 `loadavg` 与 OOM kill 会 —— 而那两个是宿主级代理量，追不到 CI 身上（硬规则 4b）。

### Proposed fix

先**决定放置**（⛔ 不要默认「就这样」）：

1. 换宿主 / 换 runner（CI 不再与 fleet 共享）；
2. 或把 CI job **钉到一个有界的 `--test-concurrency`** + 独立的 cgroup/slice；
3. 或让它与 fleet **串行**（在 fleet 的锁作用域里排队）。

无论选哪条，都要把这个选择**记录在 fleet 宿主预算被声明的那一处**（今天那份声明不存在，见 Touches 里的新文档）。

### Dedup / merge 决定

按机制去重：`gh-runner` / `self-hosted` / `GitHub Actions` / `runner` 在 todo/ready 池内命中均为 **0** ⇒ 无 open peer。merge-candidate：`.github/workflows/ci.yml` 无其它 open 任务声明为 Touches ⇒ **独立立案**（与 `gap-ci-dist-verify-node-floor` 一类的 CI 任务不同载体：那些在 workflow 内部，本条问的是**宿主机层面 CI 与 fleet 争资源**）。

## AC

> 行号：括号里 `5c192989d` 的读数是 **2026-11-06 立案轮**的锚点（保留其原始行号）；**2026-12-12 本轮**在合并 develop 之后逐条复跑，当前读数与行号见各条 *Evidence（本轮复核）* 与 `### 本轮核验（2026-12-12）`。

- [x] CI 的 suite 调用带**显式有界并发**：`grep -n 'test-concurrency' .github/workflows/ci.yml` 命中 ≥1，且该值不来自 nproc（贴行号与实际内容，⛔ 不是断言）。**Evidence（立案轮，`5c192989d`）:** 命中 6 行，执行行是 `406:              exec bash scripts/test.sh --test-concurrency=16`（其余 5 行是注释/历史，判定不按 grep 而按**解析后的 YAML 步骤文本**取，见下条）；值是字面量 16，⛔ 非 `$(nproc)`。另加两条 phase 车道 `382: QUAY_SERIAL_CONCURRENCY: "4"` / `383: QUAY_LOWCONC_CONCURRENCY: "4"` —— 只钉 main 会让 serial/lowconc 仍按宿主派生（本机 64 + 64）。三者合计 24 个并发测试 worker。 **Evidence（本轮复核，2026-12-12，合并 develop 后）：** `grep -n 'exec bash scripts/test.sh' .github/workflows/ci.yml` → `434:              exec bash scripts/test.sh --test-concurrency=16`；`grep -n 'QUAY_SERIAL_CONCURRENCY:\|QUAY_LOWCONC_CONCURRENCY:'` → `405:          QUAY_SERIAL_CONCURRENCY: "4"` / `406:          QUAY_LOWCONC_CONCURRENCY: "4"`；执行步骤正文（407-436 行）内 `nproc` 命中 **0**。谓词仍由 `plugin/test/ci-bounded-concurrency.test.mjs` 按解析后的 YAML + 引号感知的注释剥离判定（⛔ 非 grep）。
- [x] CI job 的 cgroup/slice 与 fleet **可区分**：workflow 里能读到具名 scope/slice（`systemd-run --slice=` 或等价），或在文档里记录它跑在独立的容器 scope 内并给出可核的读法（贴逐字配置 + 一次 `cat /proc/<pid>/cgroup` 的真实输出）。**Evidence（立案轮，`5c192989d`）:** 取第一条（具名 scope）。verbatim `ci.yml:392-403`：`QUAY_CI_SCOPE_UNIT="quay-ci-suite-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"` → `systemd-run --user --scope --collect --quiet --unit="${QUAY_CI_SCOPE_UNIT}" -p MemoryAccounting=yes -p OOMPolicy=continue bash -c '… cg="$(cat /proc/self/cgroup)"; case "${cg}" in *"/${QUAY_CI_SCOPE_UNIT}.scope"*) ;; *) exit 1 ;; esac; exec bash scripts/test.sh --test-concurrency=16'` —— 没进 scope 就 **exit 1**（⛔ 不是「跑完再说」）。真实 `/proc/self/cgroup` 读数（本机 user manager，systemd 255 = 容器同版本，2026-11-06）：`0::/user.slice/user-1004.slice/user@1004.service/app.slice/quay-ci-suite-probe-1.scope`；同一谓词在不套 scope 的进程上 exit 1（`…/quay-anchor-quay-1793946889475.scope` ⇒ 不匹配 ⇒ FAIL）。⚠️ 该 probe 在**宿主** user manager 上跑（`user-1004`），不是容器的 `user@0`；容器的实证留给 DoD 的真实 run。 **Evidence（本轮复核，2026-12-12）：** 合并 develop 后该块位于 `ci.yml:420-436`，逐字未变（`QUAY_CI_SCOPE_UNIT` → `systemd-run --user --scope … --unit="${QUAY_CI_SCOPE_UNIT}"` → `cg="$(cat /proc/self/cgroup)"` → 不匹配即 `exit 1` → `exec bash scripts/test.sh --test-concurrency=16`）；`plugin/test/ci-bounded-concurrency.test.mjs` 的 `AC2` case 仍绿。容器内实例化仍由 DoD 的真实 run 承载。
- [x] 宿主预算文档把 CI 列为消费者：`docs/operations/host-budget.md` 里有一行点名该 runner（service 名或 job 名）以及它被授予的预算（贴逐字行）。**Evidence:** `docs/operations/host-budget.md:51`：`| CI (`gh-runner-quay.service`, runner `tokyo-alpha-1`, job `test`) | `.github/workflows/ci.yml` job `test` → step `Run tests` → `quay-ci-suite-<run-id>-<attempt>.scope` | **16** main + **4** serial + **4** lowconc = **24** concurrent `node --test` workers | literals in `.github/workflows/ci.yml`, guarded by `plugin/test/ci-bounded-concurrency.test.mjs` |`。该文档同时记录放置决定（任务三选项中的**第 2 条**）、四条并发源、以及为何第 1/3 条不可用。**本轮复核（2026-12-12）：** 合并 develop 后该行仍在 `docs/operations/host-budget.md:51`，逐字未变；`AC3` case 绿。
- [x] 位置判据能取假（mutation 负控）：把 CI 的并发去掉（改回默认）⇒ 上条静态判据必须**变红**；恢复后变绿。红/绿两次读数都贴出来 —— 否则那条判据只是回声（硬规则 4 推论三）。**Evidence（立案轮）:** 判据 = `plugin/test/ci-bounded-concurrency.test.mjs`（9 个 case，其中 5 个是 mutation 负控）。**红**：把 `exec bash scripts/test.sh --test-concurrency=16` 改回 `exec bash scripts/test.sh` ⇒ `ℹ pass 4 / ℹ fail 5`，首条 `main-concurrency-missing: no --test-concurrency in the executed shell`（连带 AC3 的 doc 判据也红：`host-budget-doc: the workflow it certifies is not bounded`）。**绿**：恢复后 `ℹ pass 9 / ℹ fail 0`。恢复前后 `sha256sum .github/workflows/ci.yml` 同为 `0d4d3fd45fc267a7d567739f9d6c1c1a6db981edc44925e2cd616a0b11074290`（证明「恢复」是真的恢复，不是改成了别的形态）。另有四条 mutation：把字面量换成 `$(nproc)`、把 flag 挪进注释行（位置判据，⛔ 文本命中不算）、删掉 phase 车道、删掉 `--unit=` —— 各自在对应判据上变红。 **Evidence（本轮复核，2026-12-12）：** 合并 develop（ci.yml 含 develop 侧新内容）后复跑 `node --test plugin/test/ci-bounded-concurrency.test.mjs` ⇒ `ℹ tests 9 / pass 9 / fail 0`，5 个 mutation case 全绿——每个 mutation 先断言 mutant 与原载体**确有差异**（否则负控空转），再断言对应谓词变红；`⛔ No fixture seam` 的设计未变（谓词只读仓库自己的 `ci.yml` 与预算文档）。
- [x] `bash scripts/test.sh --for-task gap-ci-self-hosted-runner-shares-fleet-host --allow-thin` exit 0。**Evidence（立案轮，`5c192989d`）:** 在 worktree（HEAD `5c192989d`）跑，`EXIT=0`；输出含 `PASS: no new task-file bypass`、`PASS — every suite-slot SSoT invariant holds (0 RED)`、`PASS — every concurrency literal is at a QUAY_MAX_* definition point or a declared fallback (0 violations)`、`PASS: all 21 violation(s) are baselined in plugin/test-isolation-violations.txt`，并以本任务自己的 9/9 绿收尾；`worker-driver --verify-run` 复跑同一条命令为 `exitCode=0 / classification=green / mustFix=[]`（wallMs 109585）。scoped-gate cache 已写（`developSha=3bfecfdf3d166b29f0bf748621550d830f779538`）。 **Evidence（本轮，2026-12-12）：** `bash scripts/test.sh --for-task gap-ci-self-hosted-runner-shares-fleet-host --allow-thin` ⇒ `EXIT=0`；任务自身两个测试文件合计 `ℹ tests 15 / ℹ pass 15 / ℹ fail 0`（`ci-bounded-concurrency.test.mjs` 9 + `ci-runner-env-prereqs.test.mjs` 6）；静态检查全绿，含 `PASS: no new task-file bypass — 44 hit(s), all within the allowlist`、`PASS — every suite-slot SSoT invariant holds (0 RED)`、`PASS — every concurrency literal is at a QUAY_MAX_* definition point or a declared fallback (0 violations)`、`PASS: all 19 violation(s) are baselined in plugin/test-isolation-violations.txt`、`PASS — every declared landing target == forward branch 'develop' (0 violations)`。首跑曾以 `PREBUILT_DIST_STALE`（exit 3）拒绝，按契约在 worktree 内重建 dist 后取得上述读数。scoped-gate cache 以当轮 `git rev-parse develop` 写入。
- [x] 全量 `bash scripts/test.sh` 绿（由 driver 机械 fan-in 验证）（待外部）
  **Evidence:** 本 worker 不跑全量套件（SPEC-worker-driven-inner §5 阶段 2 分工）—— 由 fan-in 机械验证；红则由它拒绝 done 翻转。

## DoD

一次**真实** GitHub Actions run（贴 run URL）里能看到该 job 的有界 `--test-concurrency` 以及它所在的 cgroup/slice（job log 里逐字出现），且宿主预算文档已把 CI 计为一个消费者。⛔ 只改 YAML 文本、没有一次真实 run 的读数不算（DIR-026 Reading A）；⛔ 也不接受「改完等它下次跑再说」——落地判据是本任务落地后时间窗内的真实 run。

> **本轮读数（2026-12-12，只读，未触发任何 run）**：`gh api repos/yaleh/quay/actions/runners --jq '.runners[]|{name,status,busy}'` ⇒ `{"busy":false,"name":"tokyo-alpha-1","status":"online"}`；`gh run list --repo yaleh/quay --limit 3` ⇒ 2026-12-12T12:37:37Z `develop` failure / 12:32:59Z cancelled / 12:28:45Z failure。⇒ CI 通道**是活的**，但**那些 run 跑的是 develop 上的旧（无界）ci.yml**，不是本分支。DoD 仍**未达成**：它要求的是本任务落地之后、带本分支 ci.yml 的一次真实 run 的 job log。本 worker 未 push 分支、未触发 run（落地由 fan-in 完成；取证是落地后的事）。

## Evidence

> **UNPARKED**（2026-12-12）：CI 通道已恢复——真实 push-triggered runs 在跑（`gh run list --repo yaleh/quay`：2026-12-12T12:11:59Z in_progress、12:16:59Z pending；`gh api .../actions/workflows` → `CI state=active`），runner `tokyo-alpha-1` = `online`。本任务重新进入派发池，DoD 由一次真实 run 的 job log（`--test-concurrency` + cgroup/slice）取证。
>
> **Unpark 判据（可跑，一条命令）**：
> `gh api repos/yaleh/quay/actions/runners --jq '.runners[]|select(.name=="tokyo-alpha-1")|.status'` → 输出 `online` ⇒ 解除 park。

### 本轮核验（2026-12-12）

**分支状态**：`task/gap-ci-self-hosted-runner-shares-fleet-host` 上次同步停在 2026-11-06（merge-base `b45ef7ee8`），落后 develop **3427 个提交**。本轮三次 `git merge --no-edit develop`，唯一冲突在 `.github/workflows/ci.yml` 的 `Run tests` 步骤，按语义解析：

- **保留**本分支的有界执行块（`QUAY_SERIAL_CONCURRENCY`/`QUAY_LOWCONC_CONCURRENCY` + `systemd-run` 具名 scope + `/proc/self/cgroup` 自证 + `--test-concurrency=16`）；
- **保留** develop 侧在此期间恢复的 `QUAY_PREBUILT_DIST_SOURCE: ci-build-step`（develop 重新加了 build-dist 步骤，该 provenance 变量属于它）；
- **接受** develop 对已退役 `dist-verify-node-floor` job 的删除（⛔ 不复活）；
- 解析后用 `YAML.safe_load` 复核：`jobs.test` 的 `Run tests` 步骤键为 `env/name/run`，环境含三条并发/来源变量。

**发现并修掉一处真实红（即上一轮 Blocker 的点名项）**：`plugin/test/ci-runner-env-prereqs.test.mjs` 里 2026-09-16 写下的不变量「suite 并发必须 host-derived —— workflow 不得钉 lane 数」与本任务**直接冲突**，合并 develop 后相撞变红（`actual: '--test-concurrency=16' / expected: null`）。这不是 flake：上一轮 Blocker 记的 `recovery red set … added=plugin/test/ci-runner-env-prereqs.test.mjs` 就是它。

- **处理**：把不变量**收窄而不是删除**——`pin 只有在同一步同时给出【具名 cgroup scope】与【`/proc/self/cgroup` 成员自证】时才是合法的宿主预算`；裸 `--test-concurrency=N` 仍然红。旧任务 2026-09-16 的推理对它当时修复的三个缺陷仍然成立，被推翻的是它的**前提**（「这台 runner 是 CI 独占」）。
- **读数**：`node --test plugin/test/ci-runner-env-prereqs.test.mjs` ⇒ `ℹ tests 6 / pass 6 / fail 0`（含新增的两条**能取假**控制：裸 pin ⇒ `false`、有 scope 但无 cgroup 自证 ⇒ `false`）。
- 该文件因此进入本任务 `## Touches`（co-land collateral，⛔ 不是顺手改的无关文件）。

**prebuilt dist**：合并 3427 个提交后 `scripts/test.sh --for-task` 以 `PREBUILT_DIST_STALE`（exit 3）拒绝，按契约在 worktree 内重建：`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` ⇒ `EXIT=0`。

**scoped gate（最终树）**：`bash scripts/test.sh --for-task gap-ci-self-hosted-runner-shares-fleet-host --allow-thin` ⇒ `EXIT=0`（日志 400 行，`ℹ tests 15 / pass 15 / fail 0`）。

### 改动清单（commits on `task/gap-ci-self-hosted-runner-shares-fleet-host`）

- `1d3fa0a22` ci: bound the suite's concurrency and give it a named cgroup scope（`ci.yml` + `docs/operations/host-budget.md` + `plugin/test/ci-bounded-concurrency.test.mjs` + `full-suite-runner.ts` 注释指针）
- `5c192989d` / `65bddfd7f` / `809fcaf56` Merge branch 'develop'（pre-merge 步）
- `05dd75ab6` test(ci): a lane-count pin is legal only as a declared host budget（`plugin/test/ci-runner-env-prereqs.test.mjs`，收窄旧不变量以消除本轮真实红）

### DoD 未达成的确切原因（可核，不是推诿）

2026-11-06 17:37 (+0800)，**在本 worker 启动之前**，另一个宿主施救会话执行了 `systemctl --user stop` + `disable gh-runner-quay.service`（该会话逐字：「gh-runner-quay：已停且不再接活…fork 率从 ~12,000/s 降到 ~1,500/s… 代价：当时正在跑的 CI job 被杀」）。本 worker 启动后的现场读数：

```text
$ systemctl --user status gh-runner-quay.service
  Active: failed (Result: exit-code) since Fri 2026-11-06 17:38:12 CST（disabled）
$ gh api repos/yaleh/quay/actions/runners
  tokyo-alpha-1 … "status":"offline","busy":true
$ gh run list --limit 3
  pending  develop push  42196917121   ← 后续 develop push 在排队，无 runner 可接
```

⇒ **此刻不可能产出真实 run**：`yaleh/quay` 名下只有这一个 runner，它离线。而且**把它拉起来本身就是本任务要消除的伤害** —— 排队中的 develop run 会以**旧的无界 ci.yml**（`max_oversubscription: 1` ⇒ 125 main + 64 + 64）立刻开跑，正是当天 88 次 cgroup OOM kill 的负载形态。所以本 worker **没有**重启 runner。

**2026-12-12 更新**：runner 已回到 `online`（且 `busy:false`），CI 有真实 run 在跑——但那些 run 用的是 **develop 上的旧 ci.yml**。本任务落地后，同一条通道会自动跑带本分支新 ci.yml 的 job，DoD 的取证步骤不变：

1. `git push origin task/gap-ci-self-hosted-runner-shares-fleet-host`（本仓远端已有 16 个 `task/*` 分支，属常规形态）；
2. `gh workflow run ci.yml --ref task/gap-ci-self-hosted-runner-shares-fleet-host`（或落地后等 develop push 触发）；
3. 从 `test` job 日志取两行逐字读数回填本节并贴 run URL：
   `CI_SCOPE_CGROUP: 0::/user.slice/user-0.slice/user@0.service/app.slice/quay-ci-suite-<run-id>-<attempt>.scope`
   与 node 进程行上的 `--test-concurrency=16`。

**本任务的真实价值**恰好是**让重新启用变安全**：`docs/operations/host-budget.md` 开头已把这件事写成 STATUS 行（含恢复命令），使下一个人不会在无界状态下把它拉起来。

### 放置决定（任务三选项 → 选第 2 条）

记在 `docs/operations/host-budget.md`（本仓第一份宿主预算声明）：**有界并发（16/4/4）+ 具名 cgroup scope**。第 1 条（换宿主）不可用 —— 7 个 job 正是因 GitHub 账单闸被迁到这台 runner 的（`tasks/gap-metered-hosted-runner-jobs-to-self-hosted.md`）；第 3 条（进 fleet 锁作用域）要求容器参与一个它没有的 checkout 里的锁文件。

值的依据不是拍脑袋：`docs/analysis/suite-perfile-duration-baseline.json`（949 文件 / Σ 10,658 s）的 LPT makespan —— c=16 ⇒ **666 s**，c=24 ⇒ 444 s，c=123 ⇒ **283 s**，而 283 s 是**下界**（最长单文件 `ready-pool-check` 本身就是 283 s）。24 车道之后基本买不到时间；旧的无界读数约 125+64+64。

### ADR-007 暗轴记录

- L_D archguard: cycles=0, maxScc=1, entities=6177（package scope，`archguard_analyze` + `archguard_detect_cycles`，worktree HEAD `5c192989d`，`evaluated=true`）
- 同一读数下 `bridges=[]`，`edgeDeletions` 全部 `delta=0`（本次改动未移动任何依赖边：`ci.yml` 与 `docs/` 不在依赖图内，`full-suite-runner.ts` 只增注释，新文件在 `plugin/test/`）。
- 本轮新增的改动同样不移动依赖边：`plugin/test/ci-runner-env-prereqs.test.mjs` 的编辑只在既有 `node:test` 文件内改一个断言与其控制臂，不新增 import、不新增文件。
- 本轮复核：`node --experimental-strip-types plugin/scripts/dark-axis-record-check.ts gap-ci-self-hosted-runner-shares-fleet-host --root .` ⇒ `state: RECORDED`，`reading: L_D (line 85) = [0, 1, 6177]`。

## Touches

- .github/workflows/ci.yml
- plugin/scripts/full-suite-runner.ts
- plugin/test/ci-bounded-concurrency.test.mjs (new)
- plugin/test/ci-runner-env-prereqs.test.mjs
- docs/operations/host-budget.md (new)
- tasks/gap-ci-self-hosted-runner-shares-fleet-host.md

> `plugin/test/ci-bounded-concurrency.test.mjs` 是对 workflow YAML 的静态断言（⛔ 不是新增 `plugin/scripts/*.ts`，故不触发 capability-catalog / outline / laydown 三道登记闸）；`full-suite-runner.ts` 是 fleet 侧宿主预算的声明点（本次按实情只加「CI 消费者不在此处收敛」的注释指针，指向 `docs/operations/host-budget.md`）。`plugin/test/ci-runner-env-prereqs.test.mjs` 是本任务的 **co-land collateral**：它原有的「workflow 不得钉 lane 数」不变量与本任务的落地形态直接相撞，已在同一分支内收窄（见 `### 本轮核验`），⛔ 不是无关改动。

## Blocker

**2026-12-12T13:13:56.387Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: audit must be clean: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/send-keys-reliable.test.mjs,plugin/test/tmux-isolated.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：6d7d79ca-8d57-473d-ae05-da006a28bf9f

### 第 3 轮复核（2026-12-12T13:13Z 之后续做的这一轮）——两条 tmux 红点在最终树上不可复现

**本轮对最终树做了什么**（不改实现，只复核 + 取证）：`git merge --no-edit develop` ⇒ `a4002f87b`（快进 7 个提交，无冲突，AC 6/6 勾选保留）；`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`（合并后 `PREBUILT_DIST_STALE` ⇒ 按契约在 worktree 内重建）；`bash scripts/test.sh --for-task gap-ci-self-hosted-runner-shares-fleet-host --allow-thin` ⇒ `EXIT=0`，`ℹ tests 15 / pass 15 / fail 0`；`anti-drift-touches-check` ⇒ `OK: 5 actual file(s), all within declared Touches`。

**AC1–AC5 本轮在最终树上逐条复跑（⛔ 不是引用旧读数）**：`ci.yml:434 exec bash scripts/test.sh --test-concurrency=16`；`ci.yml:405-406 QUAY_SERIAL_CONCURRENCY: "4"` / `QUAY_LOWCONC_CONCURRENCY: "4"`；执行步骤正文（400–440 行）`nproc` 命中 **0**；`docs/operations/host-budget.md:51` 的 CI 消费者行逐字仍在；`node --test plugin/test/ci-bounded-concurrency.test.mjs plugin/test/ci-runner-env-prereqs.test.mjs` ⇒ 15/15 绿（含 5 个 mutation 负控）。

**上一轮的两条红点（`plugin/test/send-keys-reliable.test.mjs`、`plugin/test/tmux-isolated.test.mjs`）的归因读数是「不可复现」，逐条如下**：

- **本分支 delta 与这两个文件零交集**：`git diff --stat $(git merge-base HEAD develop)..HEAD`（排除 tasks/goals）只有 5 个文件：`.github/workflows/ci.yml`、`docs/operations/host-budget.md`、`plugin/scripts/full-suite-runner.ts`（+12 行**纯注释**）、`plugin/test/ci-bounded-concurrency.test.mjs`（新）、`plugin/test/ci-runner-env-prereqs.test.mjs`。两个红点文件不在 diff 内，其直接 import 与 delta 无交集。
- **同一棵树上 62 秒后的 rerun 就绿了**：`.quay/fan-in-suite-gap-ci-…~rerun-1797081096931-f8d12e.log` 只有 `select-tests-for-touches` 一条红（该条 develop 基线也红，见 develop-red-set `reds:1`）；紧接着的 baseline 重跑同样只红这一条。两个 tmux 文件在 rerun 与 baseline 中都是 ✔。
- **隔离与并发都复现不了**：worktree 内单跑 ⇒ `tmux-isolated` 5/5 绿、`send-keys-reliable` 34/34 绿；两者各 8 份并发（共 16 个 node 进程，私有 `TMPDIR`）⇒ 16/16 exit 0。
- **153 份历史 fan-in suite 日志里，这两条测试从未红过**：`grep -lE '✖ AC2 negative control: helper kill-server kills ONLY' .quay/fan-in-suite-*.log` 与 `'✖ AC1 e2e: fresh welcome-screen ghost text'` 各只命中本轮那 1 份。
- **同一宿主窗口内确有第二个套件在跑**：journal `20:58:26 … run-u132950.scope - bash scripts/test.sh --buckets codebuddy-models-json-ui --test-concurrency=21`（claudecodeui 工作区的 bucket 套件，`/data/home/yale/work/claudecodeui/tasks/codebuddy-models-json-ui.md`），与本套件 20:52–21:11 重叠；同窗口 journal 还有 `tmux-spawn-*` scope 失败（`Couldn't move process … No such process`）与两次负控 oom-kill scope。
- **歧义点如实标注**：上面这条**不能证明**是那个外部套件杀掉了本套件的 tmux server（两者 `TMPDIR` 与 server registry 各自独立，registry 杀进程按 runId 过滤）；它只证明「失败窗口内宿主上确有第二个套件 + scope 抖动」。**确切击杀者未定位**（宿主级、无逐进程见证），因此这一条按「不可复现 + 与本 delta 零交集」判定，而不是按「已找到根因」判定。

⇒ **结论**：这是宿主级并发/scope 抖动的表现（正是本任务 Finding 描述的第 4 类并发源形态），⛔ 不是本分支引入。**没有改这两条测试**——它们不在 `## Touches`，改它们才是无关改动。本轮不做任何实现变更，把整棵树交回 driver 的机械 fan-in 复跑。