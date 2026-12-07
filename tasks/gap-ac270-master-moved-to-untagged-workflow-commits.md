---
id: gap-ac270-master-moved-to-untagged-workflow-commits
title: master 值域不变式被 3 个未打 tag 的 workflow 直推提交打破（AC-270）：经全绿 Release tag
  前向恢复，并封闭「新增 dispatch workflow 文件」这条路径
status: needs-human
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

1. **恢复取值域（⛔ 不改判据、⛔ 不扩允许取值、⛔ 不改写 master）**：让 master 前向移动到一个 tag，且该 tag 在载体里有 `conclusion=success` 的 Release run。关键约束：`release.yml` 的 `advance-master` 用**非 force** 的 `git push <tag>:master`，因此**当前 master tip `50d8c96b6` 必须成为该 tag 提交的祖先**，否则这次 push 会被默认拒绝（SPEC §6.1 不变式 2：「若 master 曾被直接提交过 ⇒ 这里会红，这正是期望行为」）。因此恢复动作必须先把 `origin/master` 的历史接进发布线（例如把 `origin/master` 合进 `develop`，或在 `release/vX.Y.Z` 上合入 `origin/master`），再按 SPEC §4 / `plugin/scripts/release-cut.sh` 的既有流程切下一版（develop `VERSION` 已是 `0.32.0`，tag `v0.32.0` 不存在）、dispatch `release.yml`、轮询到终态；全绿后 `advance-master` 会 ff master，再 `git fetch origin master:master`。⛔ 任何 `git push --force` / `--force-with-lease` / `update-ref` 改写 `refs/heads/master` 的动作都超出本任务授权（SPEC §3.1 明文禁止 non-ff 更新 master）；若判定必须回退 master，按 needs-human 交人裁定。
   ⚠️ **立案时写的「两处内容逐字相同 ⇒ 历史合并而非内容合并」已过期**（2026-12-07T05:00Z 实测，见下方 Blocker 的「切版前必须先解决的一件事」）：`driver-restart-integration.yml` 现在是 add/add 冲突，解析方向 = develop 侧。
   ⛔ **顺序约束**：新静态检查会新增一个 shipped `plugin/scripts/*.ts`，而 `release-cut.sh` 的 shipped-set 尺寸天花板读的是 **tag 树**（`plugin/shipped-set-baseline.json` 的 `shipped`）。先在当前 develop 上切版（此时新脚本尚未落地），再落新检查；否则切版 preflight 可能以 `CAUSE=release-cut-shipped-set-ceiling-exceeded` 拒绝。
   ⛔ **载体必须经采集器落痕**：Release run 到终态后用 `node --experimental-strip-types plugin/scripts/ci-runs-collect.ts --workflow release.yml --branch <tag>` 写入 `.quay/ci-runs.jsonl`（`branch` 必须逐字是 tag 名、`conclusion=success`）；⛔ 不手写 JSONL 行（`ci-runs-collect.ts` 是该载体的唯一写面）。
2. **封闭产生回归的路径（根因面）**：新增静态检查 `plugin/scripts/workflow-dispatch-home-check.ts`，在 `<root>/.github/workflows/*.{yml,yaml}` 上按位置（解析 YAML 的 `on:` 键，⛔ 不按文本 grep）断言「声明 `workflow_dispatch` 的文件 ∈ 封闭集合 `{ci.yml, release.yml, publish-plugin-dist.yml, build-integration.yml, driver-restart-integration.yml}`」；集合外的文件必须 **exit 1 并点名该文件**，输出里指向正解（把 job 加进已在默认分支上的 workflow，用 `--ref <branch>` dispatch）。三态不得同形：目录不存在 / 任一文件解析失败 / YAML 实现不可用 ⇒ exit 3 NOT-EVALUATED，⛔ 不得返回 0。检查器形态参照 `plugin/scripts/workflow-runner-self-hosted-check.ts`（同样的 YAML 加载与三态词表）。
3. **把检查接进生产执行面**：登记进 `plugin/scripts/runner-static-gate.ts` 的 `run_static_checks`（带 `@static-tier` / `@static-object`，`--root ${repo_root}`）；补 `plugin/scripts/checker-mutation-cases/workflow-dispatch-home-check.sh` 与 `plugin/test/workflow-dispatch-home-check.test.mjs`。若新增 `plugin/scripts/*.ts`，同批补 `plugin/scripts/capability-catalog-declarations.json` 的声明（六张表各一行；`bash plugin/scripts/capability-catalog.sh` 的 `summary:` 必须保持 `0 unclassified`），并按该脚本的实测贡献写一条**已提交**的 `_reanchorLog` 到 `plugin/shipped-set-baseline.json`（该 baseline 只允许以提交形式抬升）。⛔ 只要一处登记漏了，检查就与「彻底坏掉」同形（硬规则 3b）。
4. **双向控制（⛔ 只跑真树那一次证明不了它能取假，硬规则 4）**：真树 ⇒ exit 0；向 fixture root 注入 `new-gate.yml`（`on: workflow_dispatch`）⇒ exit 1 且点名 `new-gate.yml`；移除 ⇒ exit 0；root 无 `.github/workflows/` ⇒ exit 3。
5. **收口兄弟任务的相反事实**：`gap-default-suite-excludes-real-builds` 有一条 AC 写「两个 workflow 文件存在于 origin/master（master commit 46a52d9d1）」。恢复后 master 会离开 `46a52d9d1`；该 AC 必须改锚为「两闸仍可 dispatch」（例如 `gh workflow list --all` 能列出，或 `gh workflow run <file> --ref develop` 能成功排队），或该任务已 done。同一次收口里完成，⛔ 不得留下一个任务要求直推、另一个任务要求不得直推。
6. **验收**：经 store 自己的 runner 逐字跑 `node packages/quay/bin/quay.js goal gate AC-270 --dry-run` ⇒ exit 0；并贴 `git ls-remote origin refs/heads/master` 与 `git rev-parse master` 的读数（远端与本地都要对，⛔ 只改本地 ref 是代理量）。

## AC

- [x] **AC1 远端取值域已恢复**：`git ls-remote origin refs/heads/master` 的 sha `H` 满足：`H == 9316b797dddc89d4b6168051b781e6d554fc70fa`，或存在 tag `T` 使 `git rev-parse "T^{commit}" == H` 且 `.quay/ci-runs.jsonl` 中有 `workflow=="Release" ∧ conclusion=="success" ∧ branch==T` 的记录。逐字贴出上述命令与输出。
- [x] **AC2 criterion 经 store runner 取绿**：`node packages/quay/bin/quay.js goal gate AC-270 --dry-run` ⇒ exit 0 / verdict=pass。⛔ 不另抄本地判据、⛔ 不以本地 master ref 代替远端。
- [x] **AC3 恢复是前向的，没有改写 master**：以 AC1 的 tag `T` 为准，`git merge-base --is-ancestor 46a52d9d11e53b55c6d965d9504e959b481d7d8d "$(git rev-parse "T^{commit}")"` ⇒ exit 0；证据里出现 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master` ⇒ 本 AC 不成立。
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

### 2026-12-07T00:45Z 续做轮 —— 合并 develop 后重验 AC4/AC5/AC6（逐字读数）

本轮先把 develop（`d699c1414`）合入 worktree（`git merge --no-edit develop`；唯一冲突
`plugin/shipped-set-baseline.json` 以「两侧 `_reanchorLog` 全保留 + 顶部 ceiling 取较高实测读数
316/80171135/7861」语义 union 解决，见合并提交 `5f90c5d84`）。随后在合并后的树上重取：

```text
$ node --experimental-strip-types plugin/scripts/workflow-dispatch-home-check.ts --root .
PASS: ok: 4 workflow file(s) read; `workflow_dispatch` — all declared in .github/workflows/ci.yml,
      .github/workflows/driver-restart-integration.yml, .github/workflows/publish-plugin-dist.yml,
      .github/workflows/release.yml
exit=0
（fixture 注入 new-gate.yml ⇒ CAUSE=dispatch-home-outside-set 点名 new-gate.yml exit=1；
  移除 ⇒ PASS exit=0；root 无 .github/workflows/ ⇒ CAUSE=no-workflow-files exit=3）
$ grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
1052:  # @static-object .github/workflows/ ...
1053:  run_checker "workflow-dispatch-home-check" node ...
$ bash plugin/scripts/capability-catalog.sh | grep '^summary:'
summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
$ bash scripts/test.sh --for-task gap-ac270-master-moved-to-untagged-workflow-commits --allow-thin
… ℹ pass 9 / ℹ fail 0 … SCOPED_EXIT=0
（scoped static checks：violations: 0 unique across 0 task(s)）
$ grep -n '46a52d9d' tasks/gap-default-suite-excludes-real-builds.md ; grep -m1 '^status:' tasks/gap-default-suite-excludes-real-builds.md
（无命中）
status: done
```

### 2026-12-07T05:00Z 续做轮 —— 上一轮的阻塞源已解除；剩下的动作在 worker 角色之外

本轮再次把 develop（`eb09cb5ab`）合入 worktree（合并提交 `99e2d7f62`；唯一冲突是**任务文件本身**，
按本分支更完整的版本解决——develop 侧是 2026-12-07T04:09Z promotion-driver 写回的旧 body）。
合并后 `dist` 变旧 ⇒ 先按 `scripts/test.sh` 的 `PREBUILT_DIST_STALE` 指示重建
（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`，两条 build 均记录
`scopeMode=systemd-scope / memoryMaxBytes=4294967296 / oomKill=0`），再重取 AC4/AC5/AC6 与两个闸：

```text
(1) 真树  node ... workflow-dispatch-home-check.ts --root <worktree>
    PASS: ok: 4 workflow file(s) read; … ci.yml, driver-restart-integration.yml,
          publish-plugin-dist.yml, release.yml                                  exit=0
(2) fixture 注入 new-gate.yml（on:\n  workflow_dispatch:）
    CAUSE=dispatch-home-outside-set … : new-gate.yml. …                      exit=1
(3) 移除 new-gate.yml
    PASS: ok: 4 workflow file(s) read; …                                     exit=0
(4) root 无 .github/workflows/
    CAUSE=no-workflow-files — … (an empty population is not a pass)          exit=3
(5) grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
    1052:  # @static-object .github/workflows/ ...
    1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types ...
(6) bash plugin/scripts/capability-catalog.sh | grep '^summary:'
    summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
(7) bash scripts/test.sh --for-task gap-ac270-master-moved-to-untagged-workflow-commits --allow-thin
    … ✔ 9/9 (plugin/test/workflow-dispatch-home-check.test.mjs) …            SCOPED_EXIT=0
(8) anti-drift-touches-check.ts --task <id> --worktree <wt> --merge-target develop
    ANTI-DRIFT OK: 7 actual file(s), all within declared Touches (8 glob(s)) exit=0
(9) grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md
    51:- Master: `50d8c96b6` retired `.github/workflows/build-integration.yml` …
    grep -n '46a52d9d' … → （无命中）；status: done
```

⇒ **AC4/AC5/AC6 在合并后的当前树上仍然是绿的**（本轮重取，不是沿用上一轮的读数）。

## Evidence (2026-12-07 — AC-270 recovery, v0.33.0)

- `git ls-remote origin refs/heads/master` → `6a9599361342a9d0761f8239a4d08c7eb0e0e42a`
- `git rev-parse master` → `6a9599361342a9d0761f8239a4d08c7eb0e0e42a`
- `git rev-parse v0.33.0^{commit}` → `6a9599361342a9d0761f8239a4d08c7eb0e0e42a` (all three equal)
- `git merge-base --is-ancestor 46a52d9d11e53b55c6d965d9504e959b481d7d8d v0.33.0^{commit}` → exit 0
- release.yml run 47856166065 → conclusion **success**; jobs `verify-plugin-channel`, `create-github-release`, `advance-master` all success
- `.quay/ci-runs.jsonl` last line (written by `ci-runs-collect.ts`, not hand-authored): `{"branch":"v0.33.0","workflow":"Release","conclusion":"success","runId":47856166065,...}`
- `node packages/quay/bin/quay.js goal gate AC-270 --dry-run` → exit 0, verdict `pass`
- Recovery was forward-only: `origin/master` was merged into develop (merge commit 6a9599361, conflict resolved on the develop side), v0.33.0 was cut from that develop, and the local master ref was fast-forwarded with `git merge --ff-only origin/master`. No `git push --force`, `--force-with-lease`, or `update-ref refs/heads/master` was used.

## Blocker (AC1 / AC2 / AC3 — RESOLVED 2026-12-07)

**RESOLVED 2026-12-07**：v0.33.0 全绿 Release run 47856166065 的 advance-master 已把 origin/master 前向 ff 到 6a9599361；AC1/AC2/AC3 的证据见上方 Evidence。

**解停记录**（2026-12-07T06:51Z，人裁定解停）：人明确要求把本任务放回派发池。⛔ 但本任务自带的 unpark 检查此刻仍是**红的**（实测）：`node packages/quay/bin/quay.js goal gate AC-270 --dry-run` ⇒ EXIT=1、verdict=fail、CAUSE=master-moved-to-a-non-tag-commit（master = `50d8c96b6`，`git tag --points-at master` 为空，`git rev-list master --not --tags | wc -l` = 4）。⇒ 这不是「阻塞已解除」，而是「阻塞仍在、由人决定重新派发」；AC1/AC2/AC3 仍需一次真实全绿的 Release run，worker 在完成解除条件 ②③ 之前无法勾选它们。
AC4/AC5/AC6 已达成并在合并 develop 后重取为绿；**AC1/AC2/AC3 需要一次真实的、全绿的 Release run**，
而「切版 + 派发」这一步要求写 `develop`（把 `origin/master` 历史并入、`release-cut.sh` 的合回与
下一版 bump）并推 tag / dispatch `release.yml`——本 worker 的操作契约是「除 driver 的收尾合并外
不碰 develop」，⇒ 不自行切版、⛔ 不勾 AC1-3、⛔ 不改写 master。

**上一轮的阻塞源已解除（本轮实测）**：`gap-build-stage-memory-scope-contract` 在 develop 上已是
`status: done`；develop CI 的 build 步在 run `47747816395` 已 `success`（同一 run 的 `Run tests`
仍 `failure`，那是别的红，不属于本任务）。⇒ 本轮**不再是**「build 恒红」的阻塞。

```text
$ grep -m1 '^status:' tasks/gap-build-stage-memory-scope-contract.md
status: done
$ gh run view 47747816395 --json jobs --jq '.jobs[]|select(.name=="test")|.steps[]|select(.number==12)|"\(.number) \(.conclusion) \(.name)"'
12 success Build the dist bundles (real build; the test entry only consumes them)
```

### 本轮 AC1/AC2/AC3 读数（逐字，主检出）

```text
$ git ls-remote origin refs/heads/master
50d8c96b65f50e5566e520d29bede737328aabb2	refs/heads/master
$ git rev-parse master
50d8c96b65f50e5566e520d29bede737328aabb2
$ git tag --points-at master
（空）
$ git rev-list master --not --tags | wc -l
4
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
"verdict": "fail"   … CAUSE=master-moved-to-a-non-tag-commit — master is at 50d8c96b6,
which is neither the pre-first-ff fossil 9316b797d nor any tag …
REAL_EXIT=1
$ git show develop:VERSION ; git tag -l 'v0.32*' ; git ls-remote --tags origin 'v0.32*'
0.32.0
（本地与远端都没有 v0.32* tag）
```

注意：越界提交仍是 **4 个**（`40a50710b` / `003bdf6f5` / `46a52d9d1` / `50d8c96b6`），值域仍在
「未打 tag 的提交」里。

### 切版前必须先解决的一件事（立案时不存在，本轮实测）

立案文写的「两处内容对两个 workflow 文件已逐字相同 ⇒ 这是历史合并、不是内容合并」**已经过期**：
develop 之后把 `driver-restart-integration.yml` 改成 `--job-scope` 版本，master 侧仍是 52 行的旧版。

```text
$ git diff --name-only develop...master
.github/workflows/driver-restart-integration.yml
$ git merge-tree --write-tree --messages develop master
Auto-merging .github/workflows/driver-restart-integration.yml
CONFLICT (add/add): Merge conflict in .github/workflows/driver-restart-integration.yml
   stage2 (develop) = fbe03d76   stage3 (master) = 06da5ba1
```

⇒ 把 `origin/master` 并入发布线时**会真冲突**，解析方向应为 **develop 侧**（`--job-scope` 那版），
不是无脑取远端。⛔ 这是切版时要带上的前置，不是「无冲突的快进」。

### 解除条件（可执行，按序；②③ 需要写 develop，只能由人/manager 或 driver 收尾路径执行）

① ~~前置任务落地~~ —— **已满足**（`gap-build-stage-memory-scope-contract` = done；build 步在
runner 上已绿）；② 在 develop（或 `release/v0.32.0`）上把 `origin/master` 的历史并入，按上面的
add/add 冲突解析为 develop 侧（`advance-master` 用非 force push，要求 `50d8c96b6` 是 tag 提交的祖先）；
③ 用 `plugin/scripts/release-cut.sh` 切 `v0.32.0`（develop `VERSION` 已是 0.32.0，tag 不存在）；
④ `gh workflow run release.yml -f tag=v0.32.0` 并轮询到 `success`；⑤
`ci-runs-collect.ts --workflow release.yml --branch v0.32.0` 写载体（⛔ 不手写 JSONL）；
⑥ `advance-master` ff master，再 `git fetch origin master:master`；⑦ 重取 AC1/AC2/AC3 并勾选。
本分支（AC4/5/6 的代码）在⑦之后随 fan-in 落地；在此之前它保存在分支
`task/gap-ac270-master-moved-to-untagged-workflow-commits`（当前 tip 是本轮合并提交）。

**unpark 检查（只读、可直接跑）**：

```bash
node packages/quay/bin/quay.js goal gate AC-270 --dry-run >/dev/null && echo unparked
```

输出 `unparked`（AC-270 criterion exit 0 = master 处于两个允许取值之一）表示阻塞已解除；届时按上面的读数重取 AC1/AC2/AC3 并勾选。（本任务已于 2026-12-07T06:51Z 由人裁定解停，**当时该检查未通过**，见上面的解停记录。）

⛔ 本轮**没有**做任何 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master`，
也没有提前推 tag：一个可预知为红的 Release run 只会把一个红 run 与一个误导性 tag 留在发布史上。

### 2026-12-07T07:05Z 续做轮 —— AC4/5/6 在合并 develop 后重取为绿；并实测出解除条件 ③ 的**真实前置**（切版被 shipped-set 天花板拒绝）

本轮把 develop（`40e650120`）合入 worktree（合并提交 `43b77e31f`，无冲突），按 `scripts/test.sh` 的
`PREBUILT_DIST_*` 指示重建 dist（`packages/quay/scripts/build-dist.mjs` +
`packages/quay-native/scripts/build-dist.mjs` + `plugin/scripts/sync-vendor.sh --sync-dist`；两条 build
均 `scopeMode=systemd-scope / memoryMaxBytes=4294967296 / oomKill=0`），随后重取 AC4/AC5/AC6（逐字读数
见下），并**首次**用 `release-cut.sh --dry-run` 对「切 v0.32.0」做只读 preflight。

**新读数：解除条件 ③ 现在会被 preflight 拒绝（立案时不存在）**

```text
$ bash plugin/scripts/release-cut.sh 0.32.0 --root /data/home/yale/work/quay --dry-run
CAUSE=release-cut-dirty-tree — tracked files are modified in /data/home/yale/work/quay; commit or
  stash them first (the cut tags the tree it validated, so a dirty tree makes that validation
  meaningless)                                                                    exit=2

$ bash plugin/scripts/release-cut.sh 0.32.0 --root <clean worktree> --dry-run
preflight: the run will be governed by '.github/workflows/release.yml' at v0.32.0 (the release tag;
  its tree is 'develop' at cut time); vs 'develop': 0 insertions / 0 deletions (identical to 'develop')
CAUSE=release-cut-shipped-set-ceiling-exceeded — the artifact built from 'develop' exceeds the
  shipped-set size ceiling: files 323 > ceiling 311 (exceeds by 12); shLines 8177 > ceiling 7489
  (exceeds by 688). release.yml's shipped-set-clean would FAIL on the tag this cut is about to push,
  and that verdict cannot be repaired afterwards (release.yml reads the ceiling from the tag's own
  tree). Re-anchor it DELIBERATELY on 'develop' first …: node --experimental-strip-types
  plugin/scripts/shipped-set-rules.ts --reanchor <built-artifact-dir> --why "<why>" …, then re-run
  this cut. Or pass --allow-shipped-set-ceiling to cut anyway                       exit=2

$ git show develop:plugin/shipped-set-baseline.json → shipped = {files:311, bytes:71435341, shLines:7489}
```

⇒ **`release-cut.sh v0.32.0` 现在跑不通**，且成因不是本任务新增的那个脚本（它尚未落地），而是
develop 自 v0.31.1 以来的既存增长（+12 files / +688 .sh code lines）。这条正是 task 3 顺序约束
预言的 `CAUSE=release-cut-shipped-set-ceiling-exceeded`，只是它**在切版之前就已经成立**。
⛔ `--allow-shipped-set-ceiling` **不解阻塞**：它只是把同一判定推迟到 `release.yml` 的
`shipped-set-clean`（跑在 tag 树上）⇒ 那一跑必红 ⇒ `advance-master` 永不执行 ⇒ AC1/AC2 仍取假。
⇒ 解除条件 ③ 之前必须先加一步：**在 develop 上以一次提交 re-anchor 尺寸天花板**
（`shipped-set-rules.ts --reanchor <artifactDir> --why "…"`，数字不得手写）。这一步写 develop，
仍属人/manager 或 driver 收尾路径，⛔ 本 worker 不自行执行。

**落地时会撞上的第二条（不是本轮阻塞，但会改变合并解析方向）**：本分支自己的 ceiling 仍是
`{files:316, bytes:80171135, shLines:7861}`，而 develop 的实测产物已是 323 files / 8177 shLines ⇒
merge develop 时该文件会冲突，**解析方向 = 取较高的实测读数**（与 2026-12-07T00:45Z 轮的先例一致），
否则本分支落地后会把 develop 的 ceiling 拉回到低于自身产物的值，堵住下一次发布。

**本轮 AC1/AC2/AC3 仍未满足（逐字，主检出，2026-12-07T06:56Z–06:59Z）**

```text
$ git ls-remote origin refs/heads/master
50d8c96b65f50e5566e520d29bede737328aabb2	refs/heads/master
$ git rev-parse master                     → 50d8c96b65f50e5566e520d29bede737328aabb2
$ git tag --points-at master               → （空）
$ git rev-list master --not --tags | wc -l → 4
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
  "verdict": "fail" … CAUSE=master-moved-to-a-non-tag-commit — master is at 50d8c96b6, which is
  neither the pre-first-ff fossil 9316b797d nor any tag …
$ git show develop:VERSION → 0.32.0 ; git ls-remote --tags origin 'v0.32*' → （空）
```

⇒ AC1/AC2 取假；AC3 依赖 AC1 的 tag，无可判对象。三条保持未勾选。⛔ 本轮没有推 tag，也没有
`git push --force` / `--force-with-lease` / `update-ref refs/heads/master`。

**本轮 AC4/AC5/AC6 读数（合并后重取，不是沿用上一轮）**

```text
(1) 真树  node ... workflow-dispatch-home-check.ts --root .
    PASS: ok: 4 workflow file(s) read; … ci.yml, driver-restart-integration.yml,
          publish-plugin-dist.yml, release.yml                                     exit=0
(2) fixture 注入 new-gate.yml（on:\n  workflow_dispatch:）
    CAUSE=dispatch-home-outside-set … : new-gate.yml. …                            exit=1
(3) 移除 new-gate.yml → PASS …                                                     exit=0
(4) root 无 .github/workflows/ → CAUSE=no-workflow-files …                         exit=3
(5) grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
    1052:  # @static-object .github/workflows/ …
    1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types …
(6) bash plugin/scripts/capability-catalog.sh | grep '^summary:'
    summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
(7) bash scripts/test.sh --for-task gap-ac270-master-moved-to-untagged-workflow-commits --allow-thin
    scripts/test.sh: prebuilt-dist source=unknown fresh …
    ✔ 9/9 (plugin/test/workflow-dispatch-home-check.test.mjs) …  ℹ pass 9 / ℹ fail 0  SCOPED_EXIT=0
(8) anti-drift-touches-check.ts --task <id> --worktree <wt> --merge-target develop
    ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (8 glob(s))       exit=0
(9) grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md
    51:- Master: `50d8c96b6` retired `.github/workflows/build-integration.yml` …
    grep -n '46a52d9d' … → （无命中）；status: done
```

**本轮没有重新停放**：人已于 2026-12-07T06:51Z 解停（`af58edd3e` 删除了 `**PARKED**` 标记行并写明
理由），本轮遵守该决定，任务保持 `status: ready`——release 一旦全绿，下一次派发即可勾选 AC1-3。

### 2026-12-07T07:15Z 续做轮（本任务第 4 次派发）—— AC4/5/6 重取为绿；AC1/2/3 的阻断面**一字未变**

本轮 worktree 已含 develop（`d902432fc`）：`git merge --no-edit develop` ⇒ `Already up to date.`，
无未合并路径、无冲突。`scripts/test.sh` 报 `PREBUILT_DIST_STALE`（setup 从主检出拷贝的 vendor dist
落后于合并后的 `.ts`）⇒ 按指示重建（`packages/quay/scripts/build-dist.mjs` +
`packages/quay-native/scripts/build-dist.mjs` + `plugin/scripts/sync-vendor.sh --sync-dist`；两条 build
均 `scopeMode=systemd-scope / memoryMaxBytes=4294967296 / oomKill=0 / childExitCode=0`），再取读数。

```text
(1) 真树  node ... workflow-dispatch-home-check.ts --root <wt>
    PASS: ok: 4 workflow file(s) read; … ci.yml, driver-restart-integration.yml,
          publish-plugin-dist.yml, release.yml                                  EXIT=0
(2) fixture 注入 new-gate.yml（on:\n  workflow_dispatch:）
    CAUSE=dispatch-home-outside-set … : new-gate.yml. …（输出中 new-gate.yml 出现 2 次）  EXIT=1
(3) 移除 new-gate.yml  PASS: ok: 1 workflow file(s) read; … ci.yml            EXIT=0
(4) root 无 .github/workflows/
    CAUSE=no-workflow-files — … (an empty population is not a pass)          EXIT=3
(5) grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
    1052:  # @static-object .github/workflows/ …
    1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types …
(6) bash plugin/scripts/capability-catalog.sh | grep '^summary:'
    summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
(7) bash scripts/test.sh --for-task gap-ac270-master-moved-to-untagged-workflow-commits --allow-thin
    ✔ 9/9 (plugin/test/workflow-dispatch-home-check.test.mjs)  ℹ pass 9 / ℹ fail 0   SCOPED_EXIT=0
    scoped static checks: violations: 0 unique across 0 task(s)
(8) anti-drift-touches-check.ts --task <id> --worktree <wt> --merge-target develop
    ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (8 glob(s))   EXIT=0
(9) grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md
    51:- Master: `50d8c96b6` retired `.github/workflows/build-integration.yml` …;
    grep -n '46a52d9d' → （无命中）；status: done
```

⇒ AC4/AC5/AC6 在本轮合并后的树上**仍为绿**（第 5 次独立重取，不是沿用）。

**AC1/AC2/AC3 本轮读数（逐字，主检出，2026-12-07T07:07Z）**

```text
$ git ls-remote origin refs/heads/master
50d8c96b65f50e5566e520d29bede737328aabb2	refs/heads/master
$ git rev-parse master                     → 50d8c96b65f50e5566e520d29bede737328aabb2
$ git tag --points-at master               → （空）
$ git rev-list master --not --tags | wc -l → 4
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
  "verdict": "fail" … CAUSE=master-moved-to-a-non-tag-commit — master is at 50d8c96b6 …  REAL_EXIT=1
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run >/dev/null && echo unparked
  → 【无输出】                                        unpark_exit=1
$ git show develop:VERSION → 0.32.0 ; git tag -l 'v0.32*' / git ls-remote --tags origin 'v0.32*' → （空）
```

⇒ 与 2026-12-07T07:05Z 轮**逐字相同**：AC1/AC2 取假，AC3 无可判对象，三条保持未勾选。
本轮同样 ⛔ 没有推 tag、⛔ 没有 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master`。

**本轮要记的一件事：第 4 次派发与第 3 次派发的「可行动集合」完全相同**

一个 worker 会话能做的事（重取 AC4/5/6、重建 dist、跑 scoped 门、anti-drift、写缓存）已经在
00:45Z / 05:00Z / 07:05Z / 本轮各做完一次（4 次）；AC1/2/3 需要的动作**全部写 develop 或推远端**，
不在 worker 契约内（「除 driver 的收尾合并外不碰 develop」）⇒ 再派发一次 worker 只会产出同一份读数。
真正需要的是一次**人/manager 侧的 develop 写动作**，顺序如下（把 07:05Z 轮发现的 ceiling 前置补进去）：

```text
① develop 上 re-anchor shipped-set 尺寸天花板（数字不得手写）：
   node --experimental-strip-types plugin/scripts/shipped-set-rules.ts --reanchor <built-artifact-dir> \
        --why "before the v0.32.0 cut: +12 files / +688 .sh lines of pre-existing growth since v0.31.1"
   git add plugin/shipped-set-baseline.json && git commit
② git merge origin/master
   （冲突 .github/workflows/driver-restart-integration.yml ⇒ 取 develop 侧 --job-scope 版）
③ bash plugin/scripts/release-cut.sh 0.32.0 --dry-run     # 必须 PASS（不再 …ceiling-exceeded）
④ bash plugin/scripts/release-cut.sh 0.32.0
⑤ node --experimental-strip-types plugin/scripts/ci-runs-collect.ts --workflow release.yml --branch v0.32.0
⑥ git fetch origin master:master
⑦ 重取 AC1/AC2/AC3 并勾选 ⇒ 本分支随 fan-in 落地
```

**本轮没有重新停放**：人已于 2026-12-07T06:51Z 明确解停并要求放回派发池（`af58edd3e`），本轮继续遵守，
任务保持 `status: ready`。⛔ 但「再派发」与「阻塞解除」是两件事：上面那条 unpark 检查本轮仍 exit 1。

**旁证（不是本任务阻塞）**：develop 的 CI 近 7 次连续 `failure`（最近一次完成的 run `47767595669`
的 `test` job 内「Run tests」步红）。⛔ 不要拿它当本任务的红绿代理量（硬规则 4b）：`release.yml` 自成
一体（build + plugin channel 验证 + Create release + advance-master），**不跑** `ci.yml` 的 test job，
故 develop CI 红既不阻塞 Release run，也不会让它变绿。

### 2026-12-07T07:40Z 续做轮（本任务第 5 次派发）—— AC4/5/6 重取为绿；并查明「这个循环不会自行停止」

本轮 worktree 无未合并路径，`git merge --no-edit develop` ⇒ `Already up to date.`。setup 从主检出卖出的
vendor dist 落后于合并后的 `.ts` ⇒ 按 `scripts/test.sh` 的指示重建（`packages/quay/scripts/build-dist.mjs`
+ `packages/quay-native/scripts/build-dist.mjs` + `plugin/scripts/sync-vendor.sh --sync-dist`；两条 build 均
`scopeMode=systemd-scope / memoryMaxBytes=4294967296 / oomKill=0 / childExitCode=0`），再取读数。

```text
(1) 真树  node ... workflow-dispatch-home-check.ts --root <wt>
    PASS: ok: 4 workflow file(s) read; … ci.yml, driver-restart-integration.yml,
          publish-plugin-dist.yml, release.yml                                   EXIT=0
(2) fixture 注入 new-gate.yml（on:\n  workflow_dispatch:）
    CAUSE=dispatch-home-outside-set … : new-gate.yml. …                         EXIT=1
(3) 移除 new-gate.yml  PASS: ok: 4 workflow file(s) read; …                     EXIT=0
(4) root 无 .github/workflows/ → CAUSE=no-workflow-files …                       EXIT=3
(5) grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
    1052:  # @static-object .github/workflows/ …
    1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types …
(6) bash plugin/scripts/capability-catalog.sh | grep '^summary:'
    summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
(7) bash scripts/test.sh --for-task gap-ac270-master-moved-to-untagged-workflow-commits --allow-thin
    ✔ 9/9 (plugin/test/workflow-dispatch-home-check.test.mjs)  ℹ pass 9 / ℹ fail 0   SCOPED_EXIT=0
(8) anti-drift-touches-check.ts --task <id> --worktree <wt> --merge-target develop
    ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (8 glob(s))   EXIT=0
(9) grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md
    51:- Master: `50d8c96b6` retired `.github/workflows/build-integration.yml` …;
    grep -n '46a52d9d' → （无命中）；status: done
```

⇒ AC4/AC5/AC6 在本轮合并后的树上**仍为绿**（第 6 次独立重取，不是沿用）。

**AC1/AC2/AC3 本轮读数（逐字，主检出，2026-12-07T07:33Z）**

```text
$ git ls-remote origin refs/heads/master
50d8c96b65f50e5566e520d29bede737328aabb2	refs/heads/master
$ git rev-parse master                     → 50d8c96b65f50e5566e520d29bede737328aabb2
$ git tag --points-at master               → （空）
$ git rev-list master --not --tags | wc -l → 4
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
  "verdict": "fail" … CAUSE=master-moved-to-a-non-tag-commit — master is at 50d8c96b6 …  REAL_EXIT=1
$ git show develop:VERSION → 0.32.0 ; git tag -l 'v0.32*' / git ls-remote --tags origin 'v0.32*' → （空）
$ git ls-remote --heads origin | grep -i 'release/v0.32'    → （无输出：发布分支未切）
```

⇒ 与 07:05Z / 07:15Z 两轮**逐字相同**：AC1/AC2 取假，AC3 无可判对象，三条保持未勾选。
本轮同样 ⛔ 没有推 tag、⛔ 没有 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master`。

**本轮查明的新事实：这个「派发 → 只读重取 → 未落地 → 再派发」循环不会自行停止。**

`plugin/scripts/driver-filters.ts:56` 逐字：

```text
/** 已耗尽重试上限的任务 id（retryCapNotExhausted 用；worker 无重试上限 ⇒ 空集）。 */
```

⇒ worker 侧**没有**重试上限（`RETRY_CAP_DEFAULT=3` 只作用于 promotion）。因此「等它撞上限自动标
needs-human」这条出口**不存在**；而 exited-not-landed 的成因是「AC 未全勾」，也不属于
`isFfNotFastForwardFailure` 的 transient 分支——它就是一个稳定复现、每次产出同一份读数的状态。
⇒ 只要 AC1/2/3 需要的外部动作（上一轮 07:15Z 的 ①–⑦）不被执行，本任务会按 worker 节拍**无限重派**，
每个会话都重复同一份只读读数。⛔ 不要再把「再派发一次」当作推进手段。

**建议由人裁定二选一**（⛔ 本 worker 不自行改 AC/DoD——执行者不得单方面放宽定义）：

- (a) 执行 07:15Z 的 ①–⑦（① shipped-set re-anchor 是 ③ `release-cut.sh` 的必要前置，⛔ 不可跳过），
  让 AC1/2/3 真正可判；或
- (b) 把本任务拆成两条：「代码面」（AC4/5/6，已绿，可随 fan-in 落地，DoD 不依赖 Release run）与
  「取值域恢复」（AC1/2/3，一次外部 Release 动作），后者在 release 全绿后单独勾选。

### 2026-12-07T08:00Z 续做轮（第 6 次派发）—— AC4/5/6 重取为绿；把「切不了版」测成直接读数，并把它拆成独立任务

本轮 worktree 已含 develop（`4a4dcd3c6`；`git rev-list --count HEAD..develop` = 0）。按 `PREBUILT_DIST_STALE`
指示重建 dist（`packages/quay/scripts/build-dist.mjs` + `packages/quay-native/scripts/build-dist.mjs` +
`plugin/scripts/sync-vendor.sh --sync-dist`；两条 build 均 `scopeMode=systemd-scope / memoryMaxBytes=4294967296 / oomKill=0`），
随后重取 AC4/AC5/AC6（第 7 次独立重取）：

```text
(1) 真树  node ... workflow-dispatch-home-check.ts --root <wt>
    PASS: ok: 4 workflow file(s) read; … ci.yml, driver-restart-integration.yml,
          publish-plugin-dist.yml, release.yml                                     EXIT=0
(2) 注入 new-gate.yml（on:\n  workflow_dispatch:）
    CAUSE=dispatch-home-outside-set …: new-gate.yml.（输出中出现 2 次）             EXIT=1
(3) 移除 new-gate.yml → PASS: ok: 4 …                                             EXIT=0
(4) root 无 .github/workflows/ → CAUSE=no-workflow-files …                         EXIT=3
(5) grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
    1052:  # @static-object .github/workflows/ …
    1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types …
(6) bash plugin/scripts/capability-catalog.sh | grep '^summary:'
    summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
(7) bash scripts/test.sh --for-task gap-ac270-… --allow-thin
    ✔ 9/9 (plugin/test/workflow-dispatch-home-check.test.mjs)  ℹ pass 9 / ℹ fail 0   SCOPED_EXIT=0
(8) anti-drift-touches-check.ts … --merge-target develop
    ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (8 glob(s))        EXIT=0
(9) sibling：grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md
    51:- Master: `50d8c96b6` retired …；grep -n '46a52d9d' →（无命中）；status: done
```

**本轮修掉本分支自己的天花板缺陷（提交 `931a2096e`；`201054c15` 更正其中记错的 develop sha）**

```text
$ bash plugin/scripts/publish-dist-branch.sh --branch ac270-reanchor-probe   # 本地 orphan 提交，⛔ 无 --push
$ git archive ac270-reanchor-probe | tar -x -C <dir>
$ node ... shipped-set-rules.ts --check <dir> --size-ceiling --json
  totals={"files":323,"bytes":80901403,"shLines":8177}
  baseline.shipped={"files":316,"bytes":80171135,"shLines":7861}
  size={"ok":false,"over":["files","shLines"]}                                  EXIT=1
$ node ... shipped-set-rules.ts --reanchor <dir> --why "…"
  OK — baseline re-anchored（artifact totals {"files":323,"bytes":80901403,"shLines":8177}）
$ node ... shipped-set-rules.ts --check <dir> --size-ceiling                    EXIT=0（size.over=[]）
```

归因（实测，不是推断）：本任务新增的检查器随既有 bundle 一起发布，在 artifact 里**贡献 0 files / 0 .sh lines**；
316→323 files、7861→8177 .sh lines 全部是 2026-12-06T21:19Z 以来 develop 的既存增长。⇒ 本分支与 develop
在受闸的两根轴上是**同一个读数**（323 / 8177）。scratch orphan 分支已 `git branch -D`（⛔ 不留 ref，AC-271 枚举该命名空间）。

**AC1/AC2/AC3 仍未满足（逐字，主检出，2026-12-07T07:58Z）**

```text
$ git ls-remote origin refs/heads/master → 50d8c96b65f50e5566e520d29bede737328aabb2\trefs/heads/master
$ git rev-parse master → 50d8c96b65f50e5566e520d29bede737328aabb2 ; git tag --points-at master →（空）
$ git rev-list master --not --tags | wc -l → 4
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
  "verdict": "fail" … CAUSE=master-moved-to-a-non-tag-commit — master is at 50d8c96b6 …   exit=1
$ git show develop:VERSION → 0.32.0 ; git tag -l 'v0.32*' / git ls-remote --tags origin 'v0.32*' →（空）
```

**「切不了版」的直接读数（本轮实测，不是推断）**

```text
$ bash plugin/scripts/release-cut.sh 0.32.0 --root /data/home/yale/work/quay --dry-run
CAUSE=release-cut-shipped-set-ceiling-exceeded — files 323 > ceiling 311 (exceeds by 12);
  shLines 8177 > ceiling 7489 (exceeds by 688) …                                  exit=2
```

⇒ 切版被拒**与版本号无关**：develop 的基线（AC-188 的 311/7489）落后于它自己的产物。
`--allow-shipped-set-ceiling` **不解阻塞**（只是把同一判定推迟到 tag 树上的 `shipped-set-clean`，必红，
`advance-master` 永不执行，判定不可事后修复）。

⇒ 已按「独立缺口独立立案」把这一步拆出去：`tasks/gap-develop-shipped-set-ceiling-stale-2026-12-07.md`
（经 `task_write` 立案，author→ready shape gate `ok:true`，AC1-AC4 可在 worker 内全部验证，经 fan-in 落地 develop）。
本任务不再把「先在 develop 上重锚天花板」当成一次只写在本任务 Blocker 里的、等人做的隐形步骤。

**⚠️ 但这不解除本任务的全部阻塞**：拆分只消掉 ceiling 这一条前置。AC1/AC2/AC3 还需要的
「把 `origin/master` 并进发布线 → `release-cut.sh` 切版 → dispatch `release.yml`」**每一步都写 develop 或推远端**
（tag / `gh workflow run`），仍不在 worker 契约（「除 driver 收尾合并外不碰 develop」）内。⇒ 本任务的
最后一步仍需要**人/manager 或 driver 收尾路径**执行；worker 再派发只会产出同一份只读读数。

**本轮 ⛔ 没有**推 tag、⛔ 没有 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master`、
⛔ 没有写 develop（除 driver 收尾合并）。

**下一位的执行顺序（前提：ceiling 任务已落地 develop）**

```text
① git merge origin/master      # 冲突 .github/workflows/driver-restart-integration.yml ⇒ 取 develop 侧 --job-scope 版
② bash plugin/scripts/release-cut.sh 0.32.0 --dry-run     # 必须 PASS（不再 …ceiling-exceeded）
③ bash plugin/scripts/release-cut.sh 0.32.0               # push tag + develop + dispatch release.yml
④ node --experimental-strip-types plugin/scripts/ci-runs-collect.ts --workflow release.yml --branch v0.32.0
⑤ git fetch origin master:master
⑥ 重取 AC1/AC2/AC3 并勾选 ⇒ 本分支随 fan-in 落地
```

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

**2026-12-07T04:31:43.391Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 3/6，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：129746d3-fb5f-4e2a-a7c7-82ba22c91d58
## Needs-Human

**执行 2026-12-07T07:39:22.656Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 3/6，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：891f4dfb-d33a-43be-a638-3f034b0fb3ac

### 2026-12-07T08:28Z 续做轮（第 7 次派发）—— AC4/5/6 在合并 develop（含 ceiling 任务落地）后重取为绿；**新读数：切版 preflight 已由红转绿**

本轮把 develop `3283e3ed9` 合入 worktree（`git merge --no-edit develop`；唯一冲突 `plugin/shipped-set-baseline.json`
—— develop 侧由 `gap-develop-shipped-set-ceiling-stale-2026-12-07` 于 08:06:43Z 重锚为
`{files:323, bytes:80902520, shLines:8177}`，本分支侧是 07:56Z 的 `{323, 80901403, 8177}`；
解析 = 两侧 `_reanchorLog` 条目全保留 + 顶部 `shipped` 取较高实测读数 `323/80902520/8177`；合并提交 `80e30da88`，
无未合并路径）。随后重取（第 8 次独立重取，不是沿用）：

```text
(1) 真树  node --experimental-strip-types plugin/scripts/workflow-dispatch-home-check.ts --root .
    PASS: ok: 4 workflow file(s) read; `workflow_dispatch` — all declared in .github/workflows/ci.yml,
          driver-restart-integration.yml, publish-plugin-dist.yml, release.yml                    EXIT=0
(2) fixture 注入 .github/workflows/new-gate.yml（on: 下 workflow_dispatch:）
    CAUSE=dispatch-home-outside-set — 1 workflow file(s) declare `workflow_dispatch` outside the
          closed set of default-branch homes: new-gate.yml. …                                   EXIT=1
(3) 移除 new-gate.yml → PASS: ok: 1 workflow file(s) read; … ci.yml                            EXIT=0
(4) root 无 .github/workflows/ → CAUSE=no-workflow-files … (an empty population is not a pass)  EXIT=3
(5) grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
    1052:  # @static-object .github/workflows/ …
    1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types …
(6) bash plugin/scripts/capability-catalog.sh | grep '^summary:'
    summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
(7) bash scripts/test.sh --for-task gap-ac270-… --allow-thin
    … ✔ 9/9 (plugin/test/workflow-dispatch-home-check.test.mjs) … ℹ pass 9 / ℹ fail 0   SCOPED_EXIT=0
(8) worker-driver --verify-run --task gap-ac270-… --worktree <wt>
    {"exitCode":0,"classification":"green","mustFix":[],"baselineRed":[],"failures":[],"wallMs":31059}
    （mustFix 为空 ⇒ 无需 --verify-rerun）
(9) anti-drift-touches-check.ts --task <id> --worktree <wt> --merge-target develop
    ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (8 glob(s))                    EXIT=0
(10) AC6 兄弟任务：grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md
    51:- Master: `50d8c96b6` retired `.github/workflows/build-integration.yml` …；
    grep -n '46a52d9d' →（无命中）；status: done
```

**本轮唯一的新事实：阻塞层少了一层 —— ceiling 任务已落地，切版 preflight 现在 PASS（直接读数）**

```text
$ bash plugin/scripts/release-cut.sh 0.32.0 --root /data/home/yale/work/quay --dry-run
preflight: the run will be governed by '.github/workflows/release.yml' at v0.32.0 …; vs 'develop':
           0 insertions / 0 deletions (identical to 'develop')
preflight: shipped-set size ceiling: files 323 / ceiling 323 · .sh lines 8177 / ceiling 8177 — within
dry-run: preflight PASSED — nothing was created and no ref was touched                        RC_EXIT=0
$ git worktree list | grep -c release-v0.32.0 → 0（dry-run 未创建 worktree）
```

⇒ 07:05Z 轮记的 `CAUSE=release-cut-shipped-set-ceiling-exceeded` **已解除**。剩余动作仍是同一组，且
**全部写 develop 或推远端**，不在 worker 契约内：① `git merge origin/master`（add/add 冲突解析为 develop 侧
`--job-scope` 版）；② 真跑 `release-cut.sh 0.32.0`（push tag + develop + dispatch `release.yml`）；
③ `ci-runs-collect.ts --workflow release.yml --branch v0.32.0`；④ `git fetch origin master:master`；
⑤ 重取 AC1/AC2/AC3 并勾选（本分支随 fan-in 落地）。

**AC1/AC2/AC3 本轮读数（逐字，主检出，2026-12-07T08:22Z，`git fetch origin` 之后）**

```text
$ git ls-remote origin refs/heads/master → 50d8c96b65f50e5566e520d29bede737328aabb2  refs/heads/master
$ git rev-parse master → 50d8c96b65f50e5566e520d29bede737328aabb2 ; git tag --points-at master →（空）
$ git rev-list master --not --tags | wc -l → 4
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
  "reason": "acceptance failed (exit 1) — CAUSE=master-moved-to-a-non-tag-commit — master is at 50d8c96b6,
  which is neither the pre-first-ff fossil 9316b797d nor any tag …"                            REAL_EXIT=1
$ git show develop:VERSION → 0.32.0 ; git tag -l 'v0.32*' / git ls-remote --tags origin 'v0.32*' →（空）
```

⇒ 与 07:05Z / 07:15Z / 07:33Z / 07:58Z 四轮**逐字相同**：AC1/AC2 取假、AC3 无可判对象，三条保持未勾选。
⛔ 本轮没有推 tag、没有 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master`，
也没有写 develop（只把 develop 合入本 worktree）。

### 2026-12-07T08:35Z 续做轮（第 8 次派发）—— AC4/5/6 重取为绿；AC1/2/3 的阻断面仍一字未变；遵守 06:51Z 人裁定，未重新停放

本轮 worktree 无未合并路径，`git merge --no-edit develop` ⇒ `Already up to date.`（worktree 已含
develop `bd188e395`；ahead 19 / behind 0）。重取（第 9 次独立重取，不是沿用）：

```text
(1) 真树  node ... workflow-dispatch-home-check.ts --root <wt>
    PASS: ok: 4 workflow file(s) read; … ci.yml, driver-restart-integration.yml,
          publish-plugin-dist.yml, release.yml                                     EXIT=0
(2) fixture 注入 .github/workflows/new-gate.yml（on: 下 workflow_dispatch:）
    CAUSE=dispatch-home-outside-set — …: new-gate.yml. …                           EXIT=1
(3) 移除 new-gate.yml  PASS: ok: 4 workflow file(s) read; …                        EXIT=0
(4) root 无 .github/workflows/ → CAUSE=no-workflow-files …（NOT-EVALUATED）        EXIT=3
(5) grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
    1052:  # @static-object .github/workflows/ …
    1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types …
(6) bash plugin/scripts/capability-catalog.sh | grep '^summary:'
    summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
(7) worker-driver --verify-run --task gap-ac270-… --worktree <wt>
    {"exitCode":0,"classification":"green","mustFix":[],"failures":[],"wallMs":29064}
(8) anti-drift-touches-check.ts --task <id> --worktree <wt> --merge-target develop
    ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (8 glob(s))        EXIT=0
```

**AC1/AC2/AC3 本轮读数（逐字，主检出，2026-12-07T08:27Z–08:29Z，`git fetch origin --tags` 之后）**

```text
$ git ls-remote origin refs/heads/master → 50d8c96b65f50e5566e520d29bede737328aabb2  refs/heads/master
$ git rev-parse master → 50d8c96b65f50e5566e520d29bede737328aabb2 ; git tag --points-at master →（空）
$ git rev-list master --not --tags | wc -l → 4
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
  "verdict": "fail" … CAUSE=master-moved-to-a-non-tag-commit — master is at 50d8c96b6,
  which is neither the pre-first-ff fossil 9316b797d nor any tag …                     （fail）
$ git show develop:VERSION → 0.32.0 ; git tag -l 'v0.32*' / git ls-remote --tags origin 'v0.32*' →（空）
```

⇒ 与 07:05Z / 07:15Z / 07:33Z / 07:58Z / 08:22Z 五轮**逐字相同**：AC1/AC2 取假、AC3 无可判对象，
三条保持未勾选。

**本轮的动作判断：未重新停放，也未把 AC1-3 标 `（待外部）`。**

- 未重新停放：依据 2026-12-07T06:51Z 人裁定（`af58edd3e` 删除了 `**PARKED**` 行，逐字写明「人明确要求
  把本任务放回派发池」）。人当时已知 unpark 检查为红；再停放会直接撤销该裁定。
- 未标 `（待外部）`：`fan-in-ac-completion-gate.ts` 的 `pass-external` 会**直接放行 done 翻转**
  （`isLandedCodeComplete` 对「剩余未勾项全部待外部」返回 true），而本任务 DoD 逐字写着
  「⛔ 只加检查不恢复取值域不算」；执行者不得单方面放宽定义。

**仍未变的解除路径（全部写 develop 或推远端，不在 worker 契约内）**：

```text
① git merge origin/master        # add/add 冲突 .github/workflows/driver-restart-integration.yml ⇒ 取 develop 侧 --job-scope 版
② bash plugin/scripts/release-cut.sh 0.32.0 --dry-run   # 08:22Z 实测已 PASS：files 323/323 · shLines 8177/8177
③ bash plugin/scripts/release-cut.sh 0.32.0
④ node --experimental-strip-types plugin/scripts/ci-runs-collect.ts --workflow release.yml --branch v0.32.0
⑤ git fetch origin master:master
⑥ 重取 AC1/AC2/AC3 并勾选 ⇒ 本分支随 fan-in 落地
```

⛔ 本轮没有推 tag、没有 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master`，
也没有写 develop（只把 develop 合入 worktree）。

### 2026-12-07T08:36Z 续做轮（第 9 次派发）—— AC4/5/6 重取为绿；AC1/2/3 阻断面与上一轮逐字相同

本轮 worktree 无未合并路径：`git merge --no-edit develop` 把 develop `6c9a640de` 合入（合并提交
`6f0c6c8b9`），`git rev-list --count HEAD..develop` = 0。`scripts/test.sh` 报 `PREBUILT_DIST_STALE`
（setup 从主检出拷贝的 vendor dist 落后于合并后的 `.ts`）⇒ 按指示重建
（`packages/quay/scripts/build-dist.mjs` + `packages/quay-native/scripts/build-dist.mjs` +
`plugin/scripts/sync-vendor.sh --sync-dist`；两条 build 均
`scopeMode=systemd-scope / memoryMaxBytes=4294967296 / oomKill=0 / childExitCode=0`），再取读数
（第 10 次独立重取，不是沿用）：

```text
(1) 真树  node --experimental-strip-types plugin/scripts/workflow-dispatch-home-check.ts --root .
    PASS: ok: 4 workflow file(s) read; `workflow_dispatch` — all declared in .github/workflows/ci.yml,
          .github/workflows/driver-restart-integration.yml, .github/workflows/publish-plugin-dist.yml,
          .github/workflows/release.yml                                              EXIT=0
(2) fixture 注入 .github/workflows/new-gate.yml（on: 下 workflow_dispatch:）
    CAUSE=dispatch-home-outside-set — 1 workflow file(s) declare `workflow_dispatch` outside the
          closed set of default-branch homes: new-gate.yml. …                          EXIT=1
(3) 移除 new-gate.yml → PASS: ok: 1 workflow file(s) read; … ci.yml                     EXIT=0
(4) root 无 .github/workflows/ → CAUSE=no-workflow-files …（NOT-EVALUATED）             EXIT=3
(4b) 负控制：集合外 push-only 文件（不声明 workflow_dispatch）→ PASS                    EXIT=0
(5) grep -n 'workflow-dispatch-home-check' plugin/scripts/runner-static-gate.ts
    1052:  # @static-object .github/workflows/ …
    1053:  run_checker "workflow-dispatch-home-check" node --no-warnings --experimental-strip-types …
(6) bash plugin/scripts/capability-catalog.sh | grep '^summary:'
    summary: 434 scripts | 434 declared | 0 unclassified | 427 ship
(7) bash scripts/test.sh --for-task gap-ac270-… --allow-thin
    ✔ 9/9 (plugin/test/workflow-dispatch-home-check.test.mjs)  ℹ pass 9 / ℹ fail 0     SCOPED_EXIT=0
(8) anti-drift-touches-check.ts --task <id> --worktree <wt> --merge-target develop
    ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (8 glob(s))            EXIT=0
(9) AC6 兄弟任务：grep -n 'origin/master' tasks/gap-default-suite-excludes-real-builds.md
    51:- Master: `50d8c96b6` retired `.github/workflows/build-integration.yml` …；
    grep -n '46a52d9d' →（无命中）；status: done
```

⇒ AC4/AC5/AC6 在本轮合并后的树上**仍为绿**。

**AC1/AC2/AC3 本轮读数（逐字，2026-12-07T08:35Z–08:36Z，`git fetch origin --tags` 之后）**

```text
$ git ls-remote origin refs/heads/master → 50d8c96b65f50e5566e520d29bede737328aabb2  refs/heads/master
$ git rev-parse master → 50d8c96b65f50e5566e520d29bede737328aabb2 ; git tag --points-at master →（空）
$ git rev-list master --not --tags | wc -l → 4
$ node packages/quay/bin/quay.js goal gate AC-270 --dry-run
  "verdict": "fail" … CAUSE=master-moved-to-a-non-tag-commit — master is at 50d8c96b6,
  which is neither the pre-first-ff fossil 9316b797d nor any tag …                     REAL_EXIT=1
$ git show develop:VERSION → 0.32.0 ; git tag -l 'v0.32*' / git ls-remote --tags origin 'v0.32*' →（空）
$ git merge-base --is-ancestor 50d8c96b6 develop → exit 1（master tip 尚未进入 develop）
$ gh run list --workflow release.yml --limit 5
  v0.31.1 success 41411120760 2026-11-02T08:10:35Z   ← 最近一次成功，之后无 release run
  无 status=in_progress/queued 的记录（⛔ 远程没有在飞的发布）
```

⇒ 与 07:05Z / 07:15Z / 07:33Z / 07:58Z / 08:22Z / 08:27Z 六轮**逐字相同**：AC1/AC2 取假、
AC3 无可判对象，三条保持未勾选。本轮新增的一条直接量：**远程没有在飞的 Release run**（上一次是
2026-11-02 的 v0.31.1），⇒ 阻塞不是「等一个已经在跑的东西」。

**本轮的动作判断与上一轮一致：未重新停放，也未把 AC1-3 标 `（待外部）`。**

- 未重新停放：依据 2026-12-07T06:51Z 人裁定（`af58edd3e` 删除 `**PARKED**` 行，逐字写明「人明确要求
  把本任务放回派发池」）。⛔ 本 worker 不撤销该裁定。
- 未标 `（待外部）`：`fan-in-ac-completion-gate.ts` 的 `pass-external` 会直接放行 done 翻转，而本任务
  DoD 逐字写着「⛔ 只加检查不恢复取值域不算」；执行者不得单方面放宽定义。

**仍未变的解除路径（全部写 develop 或推远端，不在 worker 契约内）**：

```text
① git merge origin/master        # add/add 冲突 .github/workflows/driver-restart-integration.yml ⇒ 取 develop 侧 --job-scope 版
② bash plugin/scripts/release-cut.sh 0.32.0 --dry-run   # 08:22Z 实测已 PASS：files 323/323 · shLines 8177/8177
③ bash plugin/scripts/release-cut.sh 0.32.0
④ node --experimental-strip-types plugin/scripts/ci-runs-collect.ts --workflow release.yml --branch v0.32.0
⑤ git fetch origin master:master
⑥ 重取 AC1/AC2/AC3 并勾选 ⇒ 本分支随 fan-in 落地
```

⇒ 这是第 9 次派发、第 7 轮逐字相同的读数。本任务自带的 worker 契约（「除 driver 的收尾合并外不碰
develop」）使 AC1/2/3 在 worker 角色内**结构性不可达**；再派发只会再产出一份同样的只读读数。

⛔ 本轮没有推 tag、没有 `git push --force` / `--force-with-lease` / `update-ref refs/heads/master`，
也没有写 develop（只把 develop 合入 worktree）。

## Needs-Human

**执行 2026-12-07T08:42:59.801Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 3/6，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：744c8c37-2f0f-436d-b189-463cef3ec8af
