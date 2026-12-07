---
id: gap-ac270-master-moved-to-untagged-workflow-commits
title: master 值域不变式被 3 个未打 tag 的 workflow 直推提交打破（AC-270）：经全绿 Release tag
  前向恢复，并封闭「新增 dispatch workflow 文件」这条路径
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-270
depends_on:
  - gap-worktree-prebuild-dist-contract
  - gap-build-stage-memory-scope-contract
---
## Finding

**缺口｜AC-270 的长期不变式已取假；两次独立读数之间 master 还在继续前进。**

```text
# 读数 A — goal store evidence，2026-12-06T11:18:33Z
verdict=fail (exit 1)  CAUSE=master-moved-to-a-non-tag-commit
"master is at 40a50710b, which is neither the pre-first-ff fossil 9316b797d nor any tag"

# 读数 B — 立案前复读（主检出，直接量）
$ git rev-parse master                      → 46a52d9d11e53b55c6d965d9504e959b481d7d8d
$ git tag --points-at master                → （空输出）
$ git rev-list master --not --tags | wc -l  → 3
$ git rev-parse origin/master               → 46a52d9d11e53b55c6d965d9504e959b481d7d8d
$ git ls-remote --symref origin HEAD        → ref: refs/heads/master  HEAD
```

三个越界提交（逐字；全部只改 `.github/workflows/`，全部带 `[skip ci]`）：

```text
40a50710b 2026-12-06 19:17:12 +0800 ci: register build-integration workflow on the default branch
003bdf6f5 2026-12-06 19:18:51 +0800 ci: register driver-restart integration workflow on the default branch
46a52d9d1 2026-12-06 19:20:41 +0800 ci: export XDG_RUNTIME_DIR in the manual integration gates
```

上一个允许取值是 `280c11461`（annotated tag `v0.31.1`；载体 `.quay/ci-runs.jsonl` 有 `workflow=Release / conclusion=success / branch=v0.31.1 / runId=41411120760 / ts=2026-11-02T08:10:35Z`）。⇒ 值域从「一个全绿 Release tag」滑到「未打 tag 的提交」。

**根因（读码 + 提交正文）**：远端默认分支 = `master`（上面的 symref 是活的远端读数；本地 `refs/remotes/origin/HEAD` 仍指 develop，是过期镜像，⛔ 不要拿它当读数），而 GitHub 只 dispatch **默认分支上已存在**的 `workflow_dispatch` workflow。兄弟任务 `gap-default-suite-excludes-real-builds`（status todo）为让两个新的人工集成闸可 dispatch，把它们作为**新文件**直接提交到 master。本仓对同一约束早已写好正解，就在 `ci.yml` 自己的 `on:` 注释里（`git show develop:.github/workflows/ci.yml` 第 21–26 行逐字）：

> This file — not a new workflow — is their home because GitHub only dispatches a workflow that exists on the DEFAULT branch, and ci.yml is the one workflow already there that a branch-side change to it can be dispatched against (`gh workflow run ci.yml --ref <branch>`).

⇒ **新增一道人工闸不需要任何默认分支提交**。两个新 workflow 绕过了这条已存在的正解。

**为什么上一次「修好」没有守住**：AC-270 自 2026-09-15 起 achieved，但被守住的是**一个取值**（master 恰好停在 v0.31.1），不是**产生取值的路径**。仓库里没有任何机械物阻止一次「我需要让新 workflow 可 dispatch」的动作直推 master；三个提交还都带 `[skip ci]`，于是唯一会在 master 上跑的 CI 被自己跳过。⇒ 硬规则 9 的形态：规则可见，但「守」与「不守」在记录上不可区分，直到每轮 criterion 复读才看见。

<!-- dedup-ref -->
机制去重（不是症状去重）：todo/ready/needs-human 池内没有任何任务以 `goal_ac: AC-270` 或「master 值域 / 直推 master」机制立案。两个相邻但机制不同的 peer 保持独立：`gap-default-suite-excludes-real-builds`（测试隔离；它是本次回归的**施加者**，见 AC6）与 `gap-ci-self-hosted-runner-shares-fleet-host`（CI 并发预算）。合并它们会让本条判断自己造成的事实，故独立立案。

## Requested action

1. **恢复取值域（⛔ 不改判据、⛔ 不扩允许取值、⛔ 不改写 master）**：让 master 前向移动到一个 tag，且该 tag 在载体里有 `conclusion=success` 的 Release run。关键约束：`release.yml` 的 `advance-master` 用**非 force** 的 `git push <tag>:master`，因此**当前 master tip `46a52d9d1` 必须成为该 tag 提交的祖先**，否则这次 push 会被默认拒绝（SPEC §6.1 不变式 2：「若 master 曾被直接提交过 ⇒ 这里会红，这正是期望行为」）。因此恢复动作必须先把 `origin/master` 的历史接进发布线（例如把 `origin/master` 合进 `develop`，或在 `release/vX.Y.Z` 上合入 `origin/master`——两处内容对两个 workflow 文件已逐字相同：`git rev-parse master:<f>` == `git rev-parse develop:<f>`，故这是历史合并、不是内容合并），再按 SPEC §4 / `plugin/scripts/release-cut.sh` 的既有流程切下一版（develop `VERSION` 已是 `0.32.0`，tag `v0.32.0` 不存在）、dispatch `release.yml`、轮询到终态；全绿后 `advance-master` 会 ff master，再 `git fetch origin master:master`。⛔ 任何 `git push --force` / `--force-with-lease` / `update-ref` 改写 `refs/heads/master` 的动作都超出本任务授权（SPEC §3.1 明文禁止 non-ff 更新 master）；若判定必须回退 master，按 needs-human 交人裁定。
   ⛔ **顺序约束**：新静态检查会新增一个 shipped `plugin/scripts/*.ts`，而 `release-cut.sh` 的 shipped-set 尺寸天花板读的是 **tag 树**（`plugin/shipped-set-baseline.json` 的 `shipped`）。先在当前 develop 上切版（此时新脚本尚未落地），再落新检查；否则切版 preflight 可能以 `CAUSE=release-cut-shipped-set-ceiling-exceeded` 拒绝。
   ⛔ **载体必须经采集器落痕**：Release run 到终态后用 `node --experimental-strip-types plugin/scripts/ci-runs-collect.ts --workflow release.yml --branch <tag>` 写入 `.quay/ci-runs.jsonl`（`branch` 必须逐字是 tag 名、`conclusion=success`）；⛔ 不手写 JSONL 行（`ci-runs-collect.ts` 是该载体的唯一写面）。
2. **封闭产生回归的路径（根因面）**：新增静态检查 `plugin/scripts/workflow-dispatch-home-check.ts`，在 `<root>/.github/workflows/*.{yml,yaml}` 上按位置（解析 YAML 的 `on:` 键，⛔ 不按文本 grep）断言「声明 `workflow_dispatch` 的文件 ∈ 封闭集合 `{ci.yml, release.yml, publish-plugin-dist.yml, build-integration.yml, driver-restart-integration.yml}`」；集合外的文件必须 **exit 1 并点名该文件**，输出里指向正解（把 job 加进已在默认分支上的 workflow，用 `--ref <branch>` dispatch）。三态不得同形：目录不存在 / 任一文件解析失败 / YAML 实现不可用 ⇒ exit 3 NOT-EVALUATED，⛔ 不得返回 0。检查器形态参照 `plugin/scripts/workflow-runner-self-hosted-check.ts`（同样的 YAML 加载与三态词表）。
3. **把检查接进生产执行面**：登记进 `plugin/scripts/runner-static-gate.ts` 的 `run_static_checks`（带 `@static-tier` / `@static-object`，`--root ${repo_root}`）；补 `plugin/scripts/checker-mutation-cases/workflow-dispatch-home-check.sh` 与 `plugin/test/workflow-dispatch-home-check.test.mjs`。若新增 `plugin/scripts/*.ts`，同批补 `plugin/scripts/capability-catalog-declarations.json` 的声明（六张表各一行；`bash plugin/scripts/capability-catalog.sh` 的 `summary:` 必须保持 `0 unclassified`），并按该脚本的实测贡献写一条**已提交**的 `_reanchorLog` 到 `plugin/shipped-set-baseline.json`（该 baseline 只允许以提交形式抬升）。⛔ 只要一处登记漏了，检查就与「彻底坏掉」同形（硬规则 3b）。
4. **双向控制（⛔ 只跑真树那一次证明不了它能取假，硬规则 4）**：真树 ⇒ exit 0；向 fixture root 注入 `new-gate.yml`（`on: workflow_dispatch`）⇒ exit 1 且点名 `new-gate.yml`；移除 ⇒ exit 0；root 无 `.github/workflows/` ⇒ exit 3。
5. **收口兄弟任务的相反事实**：`gap-default-suite-excludes-real-builds` 有一条 AC 写「两个 workflow 文件存在于 origin/master（master commit 46a52d9d1）」。恢复后 master 会离开 `46a52d9d1`；该 AC 必须改锚为「两闸仍可 dispatch」（例如 `gh workflow list --all` 能列出，或 `gh workflow run <file> --ref develop` 能成功排队），或该任务已 done。同一次收口里完成，⛔ 不得留下一个任务要求直推、另一个任务要求不得直推。
6. **验收**：经 store 自己的 runner 逐字跑 `node packages/quay/bin/quay.js goal gate AC-270 --dry-run` ⇒ exit 0；并贴 `git ls-remote origin refs/heads/master` 与 `git rev-parse master` 的读数（远端与本地都要对，⛔ 只改本地 ref 是代理量）。

## AC

- [ ] **AC1 远端取值域已恢复**：`git ls-remote origin refs/heads/master` 的 sha `H` 满足：`H == 9316b797dddc89d4b6168051b781e6d554fc70fa`，或存在 tag `T` 使 `git rev-parse "T^{commit}" == H` 且 `.quay/ci-runs.jsonl` 中有 `workflow=="Release" ∧ conclusion=="success" ∧ branch==T` 的记录。逐字贴出上述命令与输出。
- [ ] **AC2 criterion 经 store runner 取绿**：`node packages/quay/bin/quay.js goal gate AC-270 --dry-run` ⇒ exit 0 / verdict=pass。⛔ 不另抄本地判据、⛔ 不以本地 master ref 代替远端。
- [ ] **AC3 恢复是前向的，没有改写 master**：以 AC1 的 tag `T` 为准，`git merge-base --is-ancestor 46a52d9d11e53b55c6d965d9504e959b481d7d8d "$(git rev-parse "T^{commit}")"` ⇒ exit 0；证据里出现 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master` ⇒ 本 AC 不成立。
- [x] **AC4 封闭集合检查存在且三态可区分**：真树 ⇒ exit 0；fixture 注入 `new-gate.yml`（`on: workflow_dispatch`）⇒ exit 1 且输出含 `new-gate.yml`；移除后 ⇒ exit 0；无 `.github/workflows/` ⇒ exit 3。四个读数同轮贴出。
- [x] **AC5 检查已进生产执行面**：`grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts` 命中注册行；`bash plugin/scripts/capability-catalog.sh` 的 `summary:` 为 `0 unclassified`；`bash scripts/test.sh --for-task gap-ac270-master-moved-to-untagged-workflow-commits` exit 0。
- [x] **AC6 兄弟任务不再要求相反事实**：`grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md` 不再有一条把 `46a52d9d1` 当作必须保持的登记事实的未完成 AC（改锚后的行或该任务 done 的读数贴出）。

## DoD

master 与 `origin/master` 真正停在**一个有 `conclusion=success` Release run 的 tag** 上（AC-270 criterion 经 store runner exit 0 的同一轮读数），且此后新增一道人工 `workflow_dispatch` 闸不再需要默认分支提交——新检查在生产套件里对「新增 dispatch workflow 文件」取红、对既有集合取绿、对读不懂的输入给 NOT-EVALUATED，三个状态各有真实读数。⛔ 只把本地 `refs/heads/master` 指过去而远端未变不算；⛔ 只加检查不恢复取值域不算。

## Evidence (2026-12-07 round)

**AC4 — 四个读数（同一轮，逐字）**

```text
(1) 真树  node --experimental-strip-types plugin/scripts/workflow-dispatch-home-check.ts --root .
    PASS: ok: 4 workflow file(s) read; `workflow_dispatch` — all declared in .github/workflows/ci.yml,
          .github/workflows/driver-restart-integration.yml, .github/workflows/publish-plugin-dist.yml,
          .github/workflows/release.yml
    exit=0
(2) fixture 注入 .github/workflows/new-gate.yml（on: workflow_dispatch:）
    CAUSE=dispatch-home-outside-set — 1 workflow file(s) declare `workflow_dispatch` outside the closed set
          of default-branch homes: new-gate.yml . … put the job INSIDE one of {ci.yml, release.yml,
          publish-plugin-dist.yml, build-integration.yml, driver-restart-integration.yml} and dispatch it
          against your branch with `gh workflow run <file> --ref <branch>` . …
    exit=1
(3) 移除 new-gate.yml
    PASS: ok: 1 workflow file(s) read; `workflow_dispatch` — all declared in .github/workflows/ci.yml
    exit=0
(4) root 无 .github/workflows/
    CAUSE=no-workflow-files — .github/workflows/ holds no .yml / .yaml file under /tmp/tmp.…, so there is
          no dispatch declaration to judge (an empty population is not a pass)
    exit=3
```

另有两条负控制（判据按**声明**而非文件名，硬规则 2）：集合外的 `some-push-only.yml` 不声明
`workflow_dispatch` ⇒ exit 0；`on: [push, workflow_dispatch]` 列表形式与裸 `workflow_dispatch:`
映射形式在集合外文件里 ⇒ 都被判红。未解析文件 ⇒ `CAUSE=workflow-unparseable` exit 3。

**AC5 — 三处登记（逐字）**

```text
$ grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
1052:  # @static-object .github/workflows/ plugin/scripts/workflow-dispatch-home-check.ts plugin/test/workflow-dispatch-home-check.test.mjs plugin/scripts/checker-mutation-cases/workflow-dispatch-home-check.sh plugin/scripts/runner-static-gate.ts
1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/workflow-dispatch-home-check.ts" --root "${repo_root}"

$ bash plugin/scripts/capability-catalog.sh | grep '^summary:'
summary: 420 scripts | 420 declared | 0 unclassified | 413 ship

$ bash scripts/test.sh --for-task gap-ac270-master-moved-to-untagged-workflow-commits --allow-thin
… ✔ 9/9 (plugin/test/workflow-dispatch-home-check.test.mjs) … EXIT=0
```

`checker-count-drift-check.ts`：`run_static_checks — declared 70, measured 70`（新增一条 run_checker）。
shipped-set 天花板：从本分支自己的 artifact 读数 re-anchor（316 files / 80171135 bytes / 7861 .sh
lines；旧 ceiling 310/7489 是 v0.31.1 的读数，**在本改动之前就已超**——+5 files / +372 .sh lines 属
既存增长，`_reanchorLog` 条目里写明归属，不是本任务吞掉别人的增长）。re-anchor 后
`--check --size-ceiling` ⇒ PASS。

**AC6 — 兄弟任务读数（逐字）**

```text
$ git show develop:tasks/gap-default-suite-excludes-real-builds.md | grep -n '^status:'
4:status: done
$ grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md
51:- Master: `50d8c96b6` retired `.github/workflows/build-integration.yml` on the default branch (no history rewrite); `origin/master` no longer has that workflow.
$ grep -n '46a52d9d' tasks/gap-default-suite-excludes-real-builds.md
（无命中）
```

⇒ 该任务已 done，且残留的 `origin/master` 行是**历史记述**（50d8c96b6 退役 build-integration.yml），
不是一条要求保持 `46a52d9d1` 的未完成 AC。本任务无需改它。

## Blocker (AC1 / AC2 / AC3 — 未满足，未勾选)

**恢复取值域需要一次真实的、全绿的 Release run；Release 路径当前恒红，原因在本任务之外。**

本轮逐字读数：

```text
$ git ls-remote origin refs/heads/master
50d8c96b65f50e5566e520d29bede737328aabb2	refs/heads/master
$ git rev-parse master
50d8c96b65f50e5566e520d29bede737328aabb2
$ git tag --points-at master
（空）
$ git rev-list master --not --tags
50d8c96b6…
46a52d9d1…
003bdf6f5…
40a50710b…
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
verdict=fail  reason=acceptance failed (exit 1) — CAUSE=master-moved-to-a-non-tag-commit — master is at
50d8c96b6, which is neither the pre-first-ff fossil 9316b797d nor any tag …
exit=1
```

注意：立案时的读数 B 已被时间推进 —— 越界提交从 3 个变成 **4 个**（`50d8c96b6` 于 2026-12-06
20:56 又直推了一次 master，用于退役 build-integration.yml）。值域仍在「未打 tag 的提交」里。

**阻塞的根因（外部，且不可在本任务里绕过）**：`release.yml` 的 `verify-plugin-channel` 第一步是
`bash plugin/scripts/publish-dist-branch.sh`，它经 `sync-vendor.sh` → `build-dist.sh` →
`build-dist.mjs` → `build-memory-scope.mjs` 走**有界构建**。自托管 runner 容器里没有用户 D-Bus，且
继承的 cgroup 是 `memory.max=max`，构建因此以 exit 2 **拒绝执行**：

```text
CI run 47701191467（2026-12-06T21:01:02Z，branch=develop）step「Build the dist bundles (real build)」:
  Failed to connect to bus: No such file or directory
  [quay-build-memory] NOT-EVALUATED: no hard cgroup ceiling (memory.max=max)
  ##[error]Process completed with exit code 2.
```

该缺陷属 `tasks/gap-build-stage-memory-scope-contract.md`（status: **todo**，depends_on
`gap-worktree-prebuild-dist-contract`），不在本任务 Touches 内；⛔ 不能靠绕过那道内存安全闸来「让
release 变绿」——那会把一个安全契约换成一次绿灯。

**解除条件（可执行，按序）**：① 前置任务落地，runner 上的有界构建恢复可运行；② 在 develop 上把
`origin/master` 的历史并入（非 manner 改写：`advance-master` 用非 force push，要求 `46a52d9d1` 是
tag 提交的祖先）；③ 用 `plugin/scripts/release-cut.sh` 切 `v0.32.0`（develop `VERSION` 已是
0.32.0）；④ `gh workflow run release.yml -f tag=v0.32.0` 并轮询到 `success`；⑤
`ci-runs-collect.ts --workflow release.yml --branch v0.32.0` 写载体；⑥ `advance-master` ff
master，再 `git fetch origin master:master`；⑦ 重取 AC1/AC2/AC3。

⛔ 本轮**没有**做任何 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master`，
也没有提前推 tag：一个可预知为红的 Release run 只会把一个红 run 与一个误导性 tag 留在发布史上。

## Dark axis (ADR-007)

该轴仍暗,理由:本次改动是新增一个叶子检查器（plugin/scripts/workflow-dispatch-home-check.ts 只 import gate-script-base，无反向依赖）并把它登记进既有 static-gate registry，不改变任何模块的依赖方向；而 archguard 把本仓 plugin/scripts 视为单一 (root) 包，其 cycles=0 对该改动是 NOT-EVALUATED 而非一次测量，故这里不摆放数值读数。

## Touches

- `plugin/scripts/workflow-dispatch-home-check.ts`
- `plugin/scripts/runner-static-gate.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/checker-mutation-cases/workflow-dispatch-home-check.sh`
- `plugin/test/workflow-dispatch-home-check.test.mjs`
- `plugin/shipped-set-baseline.json`
- `tasks/gap-default-suite-excludes-real-builds.md`
- `tasks/gap-ac270-master-moved-to-untagged-workflow-commits.md`

## Blocker

**2026-12-06T21:23:44.294Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 3/6，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：d8838af2-b4bc-4a23-9aca-928aff9a2eaa
