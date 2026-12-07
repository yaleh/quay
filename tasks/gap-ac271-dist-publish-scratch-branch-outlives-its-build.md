---
id: gap-ac271-dist-publish-scratch-branch-outlives-its-build
title: AC-271 连续 33 天红（1537 次 fail 读数）：dist 发布脚本把 scratch 分支造进 release
  命名空间后退出，janitor 对「无 tag、未合并」按设计不删 ⇒ 这个生产者在任何路径上都没有收尾者
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-271
depends_on:
  - gap-worktree-prebuild-dist-contract
---
**type:** execution

## Finding

**缺口｜AC-271 的保证自 2026-11-01T01:44Z 起失效至今 33 天，失败读数是【连续 1537 次】而不是一次红窗；而负责自动收尾的 janitor 每一轮都看见了它，并按自己的设计正确地拒绝删除。**

判据最后一次 pass：`2026-11-01T01:41:37.650Z`；违规 ref 诞生：`2026-11-01T01:44:21Z`；第一条 fail：`2026-11-01T01:57:59.490Z`。本轮两次独立复测（直接量）：`2026-12-04T01:41:38.978Z` 与 `2026-12-04T01:44:59.990Z`，同为 `CAUSE=release-branch-not-parked-on-a-tag — 1 of 1 release branches have a tip that is not any tag: release/hotfix-0301-reanchor-2463269`。

| 量 | 读数 | 怎么读的（可复跑） |
|---|---|---|
| 枚举结果 | 恰好 1 条：`release/hotfix-0301-reanchor-2463269` | `git for-each-ref --format='%(refname:short)' 'refs/heads/release-*' 'refs/heads/release/*'` |
| tip | `27e4ca13658d88f7f1fefdb101a6e66a96dfed44` | `git rev-parse` |
| `tag --points-at` | 空 | `git tag --points-at release/hotfix-0301-reanchor-2463269` |
| 与 base 的关系 | **无共同祖先**（`git diff develop...<b>` → `fatal: no merge base`）；`git rev-list --count develop..<b>` = 1 | 同上 |
| 该 tip 的提交 | 1 个、**orphan**、author `quay-dist-publish <dist-publish@quay.invalid>`、`Sun Nov 1 09:44:21 2026 +0800`、首行 `dist-plugin: build from 11cb6efac`，正文逐字署名 `Built by plugin/scripts/publish-dist-branch.sh (DIR-108/M172) …` | `git log -1 --format=…` |
| 上游源提交 | `11cb6efac` = `release: hotfix/v0.30.1 — bump VERSION to 0.30.1 + stamp carriers`，**在 develop/author 上且被 tag `v0.30.1` 覆盖** ⇒ 产物可复现，删除不丢唯一工作 | `git branch -a --contains 11cb6efac`、`git tag --contains 11cb6efac` |
| 远端是否有它 | 无 | `git ls-remote --heads origin 'refs/heads/release/*'` → 空 |
| 是否有 worktree 持有它 | 无 | `git worktree list` |
| 生产红读数的持续量 | AC-271 自 `2026-11-01T01:44:21Z` 起 fail **1537** 次、pass **0** 次（`.quay/gate-events.jsonl` 里 AC-271 累计 fail 1829 / pass 13908，最后一次 pass 即上述 `01:41:37.650Z`） | 逐行解析 `.quay/gate-events.jsonl`（`item_id=AC-271`） |
| janitor 每轮读数 | `evaluated:true, verdict:"left-alone-no-license", branchCount:1, decisions:[{branch:"release/hotfix-0301-reanchor-2463269", disposition:"left-alone-no-license", license:"no-license", exit:13}]` | `.quay/worker-round.jsonl` 的 `release_branch_janitor` 字段（该分支名命中 11645 行） |

⚠️ 口径说明（硬规则 2）：`11645` 是**含该分支名的轮记录行数**，`1537` 是**判据 fail 读数条数**——两者都不是「有多少轮在跑」，只是「这条红被生产观测到了多久」。

**生产者（可查，机件读数而非手搓）**：`plugin/scripts/publish-dist-branch.sh`。它在**开始**时删一次同名分支（`git -C "$REPO_ROOT" branch -D "$BRANCH"`），随后用 orphan worktree 造分支、提交、推送；退出时 `cleanup()` 只删 **worktree**（`git worktree remove --force`），**从不删它自己造的那条 branch**。`--branch` 是自由参数，没有任何名字约束 ⇒ 任何调用方传一个 release 形态的名字，就在共享 `refs/heads` 里永久留下一条 release 分支。

`plugin/scripts/release-cut.mjs:637-639` 把这条安全前提写死了：*「`publish-dist-branch.sh` deletes any same-named branch before it starts, which is safe only because **the name cannot belong to anyone else**」*——当名字落在 `release/` 命名空间时这个前提**是假的**：那正是 AC-271 逐条枚举并判定的集合。`release-cut.mjs:791` 的失败提示还在教人这样取读数：`bash plugin/scripts/publish-dist-branch.sh --branch <scratch>`。

**为什么 janitor 不删（它的行为是对的，缺陷不在它）**：`release-branch-janitor.ts` 的许可只有两种（`tag:<name>` / `merged-into:<base>`），两者都不成立就是 `left-alone-no-license`——文件头逐字写着这一态就是「AC-271 必须继续抓到的『删除会丢工作』形态」。该分支 tip 是无 tag 的 orphan、与 develop 无共同祖先 ⇒ 按设计留在原地。⇒ **这条保证没有任何一条路径能收尾它：生产者不删、janitor 无许可删、也没有任何人被要求记得删。**

**为什么前面四次修复都没有保住（逐条对账，均为已 done 的任务）**——它们共同的前提是「release 命名空间只由切版动作写入」，于是各修一个生产者：
- `gap-release-branch-deleted-after-merge` —— 建了 `release-branch-finish.sh`（载体）；
- `gap-ac271-finish-step-needs-self-acting-carrier` —— 把 janitor 挂进 worker-driver 的每轮家务（切版分支忘删 ⇒ 一个 tick 内收尾）；
- `gap-ac271-build-reading-creates-shared-release-ref` —— 建 `release-reading-sandbox.ts`（取读数不再向源仓库写 ref）；
- `gap-ac271-release-branch-outlives-its-tag-again` —— 对齐 finish 的合规定义与判据。

四者覆盖的都是【切版】与【取读数】两个生产者。**dist 发布是第三个生产者，从来没有被这条不变量覆盖**：它按设计必须在 release 形态的分支上构建（`resolve-version` 的 release/dev 模式取决于分支名），却没有把「用完即弃」实现成任何一条路径；而它的产出形态（orphan、无 tag、不合并）恰好就是 janitor 无许可的那一类 ⇒ 三者叠加成永久红。⛔ 这不是「某次忘了删」——删的动作从来没有被安排给任何人。

<!-- dedup-ref -->机制去重与粒度：`tasks/gap-ac271-*.md` 三条与 `gap-release-branch-deleted-after-merge` 均已 done 且机制不同（见上段逐条对账，本任务是第三个生产者的收尾臂与预防臂）。开放任务中只有 `gap-codex-skills-pack-parity-and-install-loop`（ready，codex 技能包一致性）与 `gap-routine-semantic-dedup-scan-release-branch-prefix`（needs-human，release-model 前缀推导的重复实现）声明了相邻文件；本任务**保留独立**：验收面就是 AC-271 这条长期保证本身，与二者无共同验收面，文件重叠由调度器串行化吸收。

**为什么不能靠「再删一次」收口**：这次删掉，下一次任何人在 hotfix/reanchor 流程里再跑一次 `publish-dist-branch.sh --branch release/…` 就会再造一条同样的永久红。所以本任务必须两条臂同时落地：**预防臂**（这个生产者不得把名字写进 release 命名空间）与**收尾臂**（已经写进去的、且可判为发布产物的孤儿 ref，有一个自动收尾的许可）。⛔ 判据一字不改——红的是保证，不是判据。

## AC

- [x] AC1 违规 ref 消失且判据在**共享 ref 命名空间**上真绿两次：`git for-each-ref --format='%(refname:short)' 'refs/heads/release-*' 'refs/heads/release/*'` 输出为空，随后 `node packages/quay/bin/quay.js goal gate AC-271` 连跑两次、两次都是 `{"verdict":"pass"}` 且 exit 0；把两次输出贴进任务体。删除前把安全依据三条读数贴进任务体：`git ls-remote --heads origin 'refs/heads/release/*'` 为空、无 worktree 持有该分支、源提交 `11cb6efac` 在 develop 且被 `v0.30.1` 覆盖。
- [x] AC2 预防臂（publisher 不得把 scratch 分支写进 release 命名空间）：`bash plugin/scripts/publish-dist-branch.sh --branch release/hotfix-probe --no-build`（fixture 仓库，⛔ 不跑 40s 真构建）exit ≠ 0、stderr 带具名 `CAUSE=`，且运行前后 `git for-each-ref refs/heads/release-*` 无新增 ref；反向臂：`<declared-prefix>cut-preflight-artifact-<pid>` 形态（release 切版 preflight 的唯一合法用法）仍被接受——否则等于打断切版。两条都由一条**真跑脚本**的测试覆盖。
- [x] AC3 收尾臂（janitor 获第三条许可）：同一 fixture 测试里同时断言三态——(a) orphan 发布产物分支（无父提交、commit message 带 `Built by plugin/scripts/publish-dist-branch.sh` 溯源行、不在 `refs/remotes/*`、tree 有 `.claude-plugin/plugin.json` 且**无** `tasks/`）⇒ `finished-via-carrier`，经 `release-branch-finish.sh` 真删（fixture 里 ref 消失、`.quay/release-branch-finish.jsonl` 新增一行）；(b) 对照负臂：tip 是**有历史的未合并提交**的 `release/v0.0.0-nc` ⇒ 仍 `left-alone-no-license`、ref 保留，且 AC-271 criterion 逐字对该 fixture 仍 exit 1（判据没被放宽）；(c) 在飞负臂：分支名带 pid 且该 pid 存活（或该分支在某活 worktree 的 HEAD 上）⇒ 不删，取值与 (b) 可区分。
- [x] AC4 新许可取值可区分：新值出现在 `JANITOR_LICENSE_KINDS` 与 `--vocabulary-json` 输出里，且与 `form=`（`none/merged/tagged/cut`）取值无交集；`plugin/test/release-branch-janitor.test.mjs` 的词汇守卫 exit 0。
- [x] AC5 仪器失败不与「已收尾」同形：当远端 ref 表或 publisher 溯源**读不出**时，janitor 必须走 `instrument-failure`（exit 2 + 具名 `CAUSE=`），⛔ 不得落到 `finished-via-carrier`；用一条注入读失败的 fixture 验证。
- [ ] AC6 生产载体读数：落地后主检出的一次真实 worker 轮次里，`release/hotfix-0301-reanchor-2463269` 的 `release_branch_janitor` 读数为 `finished-via-carrier`（或该分支已不存在），且 AC-271 在生产 goal gate 上连续两次 pass（待外部）

## DoD

- 代码与测试合入 develop：`git log develop --oneline -1` 可查到本任务的 landing 提交。
- **真实落地而非产物**：AC-271 判据在**共享 ref 命名空间**上 exit 0（连续两次读数）——⛔ 不是「测试里造一个干净 fixture 跑绿」；本任务自己那条违规 ref 必须以**有载体的方式**消失：janitor 在生产轮次里 `finished-via-carrier`（`.quay/worker-round.jsonl` 有行），或经 `release-branch-finish.sh` 在 `.quay/release-branch-finish.jsonl` 留下一行记录。⛔ 不接受无痕迹的 `git branch -D`——那正是 2026-09-19 `release/v0.10.0` 那次「靠运气回绿」的形态。
- 三条负臂（AC3 b/c、AC5）在测试里**先真红过一次再转绿**：把实现退回旧版能看到对应断言失败，把输出贴进任务体。
- 任务体里「为什么前面四次修复没有保住」的逐条对账在落地时保留、不改写。

## Evidence（本任务执行记录，2026-12-04）

### AC1 — 删除前安全依据（三条 + 两条同轮复核）

读数环境 `/data/home/yale/work/quay`（共享 `refs/heads`），2026-12-04T15:06Z 前后：

- `git ls-remote --heads origin 'refs/heads/release/*'` → **空**（远端从未有过它）
- `git worktree list` → 无任何条目持有该分支（`grep hotfix-0301` 无命中）
- 源提交 `11cb6efac`：`git branch -a --contains 11cb6efac` → `author`、`develop`；`git tag --contains 11cb6efac` → `v0.30.1`、`v0.31.1` ⇒ 产物可复现，删除不丢唯一工作
- （复核）tip `27e4ca13658d88f7f1fefdb101a6e66a96dfed44`；`git tag --points-at release/hotfix-0301-reanchor-2463269` → 空；`git rev-list --parents -n 1` → **只输出 tip 本身**（无父提交）
- （复核）`git for-each-ref --contains=27e4ca136… --format='%(refname)' refs/remotes/` → 空；`git ls-tree -r --name-only` 含 `.claude-plugin/plugin.json`，`^tasks/` 计数 0

### AC1 — 经载体删除（不是 `git branch -D`）

`bash plugin/scripts/release-branch-finish.sh release/hotfix-0301-reanchor-2463269 --root /data/home/yale/work/quay --no-remote`：

```
artifact-license: 'release/hotfix-0301-reanchor-2463269' is the orphan publish artifact of plugin/scripts/publish-dist-branch.sh (root commit + its provenance line + not on any remote + the shipped artifact tree) — nothing outside that commit holds its content
deleted-local: release/hotfix-0301-reanchor-2463269 (license: orphan-artifact)
remote-skipped: --no-remote
release-branch-finish: trace=/data/home/yale/work/quay/.quay/release-branch-finish.jsonl
finished: release/hotfix-0301-reanchor-2463269        # exit 0
```

同一命令的 `--dry-run` 先行读数（`would-delete-local: … (license: orphan-artifact)`，exit 0，未动任何 ref）也记录了「许可先成立、再删」。

台账新增行（`.quay/release-branch-finish.jsonl`，主检出）：

```
{"ts":"2026-12-04T15:07:21Z","branch":"release/hotfix-0301-reanchor-2463269","sha":"27e4ca13658d88f7f1fefdb101a6e66a96dfed44","form":"orphan-artifact","tag":"","base":"develop","result":"deleted-local","remote_result":"skipped","exit":0}
```

删除后枚举为空：`git for-each-ref --format='%(refname:short)' 'refs/heads/release-*' 'refs/heads/release/*'` → 无输出、exit 0。

### AC1 — `goal gate AC-271` 连续两次 pass

1. `2026-12-04T15:07:27.666Z` → `"verdict":"pass"`，`"cause":null`，`"reason":"acceptance passed (exit 0)"`，exit 0，event `ba03ba55-eb57-4819-8954-e4ecbd9f86c2`
2. `2026-12-04T15:07:33.697Z` → `"verdict":"pass"`，`"cause":null`，`"reason":"acceptance passed (exit 0)"`，exit 0，event `5c202077-d599-4a1a-b823-0db369b975f1`

### AC2 — 预防臂（真跑 `publish-dist-branch.sh`）

`plugin/test/publish-dist-branch.test.mjs`（新文件，6 条用例，全部真跑脚本；fixture 仓库，`--no-build`）：release 形态名 → exit ≠ 0 + `CAUSE=publish-dist-branch-release-namespace-refused` + 运行前后 `refs/heads/` 逐字不变 + `release/*` 枚举为空；`release-*` 形态同样被拒；`<prefix>cut-preflight-artifact-<pid>` 与 `dist-plugin` **通过闸门**（读到下一阶段的 `refusing to publish an empty bundle`，⛔ 不是「stderr 为空即通过」）；**无** `release:` 声明时回落到历史默认模型仍拒；`release:` 段存在但读不出 ⇒ `CAUSE=release-model-unreadable` 拒绝（不回落到猜测）。

**实现位置**：`release-branch-finish.sh` 新增只读模式 `--assert-scratch-name <name>`（模型与「是否 release 形态」由**同一个** `release_model_matches`/`release_model_prefix` 判定，property 1 也改用它——⛔ 不复制第二份 glob）；`publish-dist-branch.sh` 在任何副作用之前调用它（`set -e` 把拒绝变成自己的非零退出）。该行由折叠一个一行的 `DIST_BYTES` 局部变量付账（`sh-census-check.ts` 的 `embeddedInterpreterLines` 读数：**6578 → 6578**，不变）。

### AC3 — 收尾臂三态（同一 fixture 测试）

`plugin/test/release-branch-janitor.test.mjs`：
- (a) orphan 发布产物分支 ⇒ `disposition=finished-via-carrier`、`license=publish-artifact`、`exit=10`、`sha` = tip；ref 消失；`.quay/release-branch-finish.jsonl` 新增 `form=orphan-artifact` / `result=deleted-local` / `sha` 相符的一行。
- (b) 对照负臂 `release/v0.0.0-nc`（有历史、未合并、无 tag）⇒ `left-alone-no-license`、`license=no-license`、ref 保留、run exit 3；**AC-271 criterion 逐字**（从 `goals/AC-271-*.md` 的 `criterion:` 块取出 heredoc 正文，⛔ 不是转抄）对该 fixture 仍 exit 1 且 stderr 带 `CAUSE=release-branch-not-parked-on-a-tag` 并点名该分支。
- (c) 在飞负臂：`release/cut-preflight-artifact-<存活 pid>` 与「被活 worktree 持有为 HEAD」两条路径都 ⇒ `left-alone-in-flight` / `license=in-flight` / ref 保留 / run verdict `left-alone-in-flight` / exit 3 / stderr `CAUSE=release-branch-janitor-left-alone-in-flight`，且与 (b) 的 `left-alone-no-license` / `no-license` **取值可区分**。

另有三条窄化负臂（同族，防「任何 orphan 都算」）：无溯源行的 orphan、带 `tasks/` 的 orphan、以及**有父提交**且正文带溯源行的分支 ⇒ 均 `left-alone-no-license`、ref 保留；远端 ref 表读不出时 ⇒ exit 2 + `CAUSE=release-branch-janitor-publish-artifact-unreadable`（帧里点名 `remote-ref-table`）且**未删**、未调用载体、未写 pass 行。

### AC4 — 词汇可区分

`JANITOR_LICENSE_KINDS` = `tag` / `merged-into` / `publish-artifact` / `in-flight` / `no-license` / `not-applicable`（`--vocabulary-json` 读同一份声明）。与 `form=`（`none`/`merged`/`tagged`/`cut`/`orphan-artifact`）无交集；`plugin/test/release-branch-janitor.test.mjs` 的词汇守卫 exit 0（其 `NEIGHBOUR_VALUES` 本轮也补入新的 finish `form=orphan-artifact`，并断言两个新 kind 不在其中）。

### AC5 — 仪器失败四态可辨

同上的两条注入读失败 fixture（PATH shim，只让 `refs/remotes/` 的 `for-each-ref` 或 `--format=%B` 的 `log` 失败）：janitor exit 2 + `CAUSE=release-branch-janitor-publish-artifact-unreadable`（帧内点名 `remote-ref-table` / `publisher-provenance`），ref 保留、载体未被调用、trace 不写 pass 行；同一 fixture 换回健康 PATH 即 `finished-via-carrier`（⇒ 断言取的是注入，不是恒真）。载体侧同样有一条：`plan` 的 trace 落 `refused-publish-artifact-unreadable`，⛔ 不与 `refused-no-license` 同形。

### DoD — 负臂先红后绿（实测，非断言）

实现落地**之前**先写了测试并真跑：
- `plugin/test/publish-dist-branch.test.mjs`：旧脚本 6 条里 **4 红**（4 条拒绝臂全部失败），落地后 6/6 绿。
- `plugin/test/release-branch-janitor.test.mjs`：旧脚本 **5 红**（词汇守卫 + AC3 三态 + AC5 两条注入）；落地后 13/13 绿。
- `plugin/test/release-branch-finish.test.mjs`：旧脚本 **4 红**（orphan 产物删除、仪器失败 + 两条 `--assert-scratch-name`）；落地后 27/27 绿。
- 三条负臂的「旧版看不到失败」只对 (b) 成立：它是**非回归对照**（判据不得被放宽），旧版本来就 `left-alone-no-license`；它与 (a) 在同一条测试里，旧版因 (a) 失败而整条红 —— 已按此如实记录，⛔ 不声称 (b) 单臂曾经红。

### 顺带关闭一条**先于本任务存在**的红（已核，非本任务引入）

`plugin/test/publish-dist-branch-closure-gate.test.mjs` 在 **pristine develop**（`git worktree add --detach /tmp/devchk develop`）上即红：其 stub 只拷了 bundler 的**入口** `build-plugin-dist.mjs`，而 5466b8d5f 给该入口加了 `./build-memory-scope.mjs` 依赖 ⇒ baseline publish 死在 `ERR_MODULE_NOT_FOUND`，closure 门根本没走到。本任务已要给该 stub 补一份 `release-branch-finish.sh`（publisher 的新依赖），同一处改成用文件里已有的 `repoRelativeImportClosure` 拷**传递闭包**（正是 CLAUDE.md 记忆里「cp 一个 checker 必须拷其传递 import」那一类），该文件 5/5 转绿。

### 2026-12-07 复核（合并 develop 449 提交之后）

- 工作树先完成上一轮遗留的 `6d7038422` 合并（唯一冲突 `plugin/test/publish-dist-branch-closure-gate.test.mjs`：develop 侧整文件删除 ⇒ 接受删除），再合入 develop `a67c04929`；两次合入后 `git rev-list --count HEAD..develop` = 0，无冲突。
- 合并后的树上三条测试文件全绿：`plugin/test/publish-dist-branch.test.mjs` 6/6、`plugin/test/release-branch-janitor.test.mjs` 13/13、`plugin/test/release-branch-finish.test.mjs` 27/27（均 exit 0）。
- AC1 重取（共享 `refs/heads`）：`git for-each-ref --format=%(refname:short) refs/heads/release-* refs/heads/release/*` 输出为空；`node packages/quay/bin/quay.js goal gate AC-271` 连跑两次皆 `"verdict":"pass"`、`"cause":null`、exit 0 —— `2026-12-07T02:51:29.107Z`（event `90831a1a-fa85-4d75-acbc-da22cb65a09a`）与 `2026-12-07T02:51:31.793Z`（event `6677fdda-2aec-4435-988b-d568d9685434`）。
- anti-drift（合并后新树）：`ANTI-DRIFT OK — 6 actual file(s), all within declared Touches`，exit 0。
- `plugin/test/publish-dist-branch-closure-gate.test.mjs` 已被 develop 的 `8b1cb76f4 refactor(test): remove build verification from automated test paths` 整文件删除 ⇒ 本节早前记录的「该文件 5/5 转绿」是本分支上存在该文件期间的真实读数，合并后该文件不复存在、该旁支修复随之作废；`## Touches` 已相应移除该条（不计入本任务的落地文件）。
- AC6 仍为（待外部）：需要落地后主检出的一次真实 worker 轮次读数，本 worker 会话无法产生（见上方 `（待外部）` 标注）。

## Dark axis（ADR-007）

- 该轴仍暗,理由:本任务只改 `plugin/scripts` 同层三个载体的许可与命名判定及其测试，不新增 `packages/` 的模块依赖边、不产生新的 god-package；本轮未取 archguard 的 L_D/L_G 读数（改动面不进入其包图）

## Touches

- `plugin/scripts/release-branch-janitor.ts`
- `plugin/scripts/release-branch-finish.sh`
- `plugin/scripts/publish-dist-branch.sh`
- `plugin/test/release-branch-janitor.test.mjs`
- `plugin/test/release-branch-finish.test.mjs`
- `plugin/test/publish-dist-branch.test.mjs`
- `tasks/gap-ac271-dist-publish-scratch-branch-outlives-its-build.md`

## Blocker

**2026-12-06T13:38:01.383Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=spawn-mechanical-fan-in: fresh mechanical fan-in process failed: (node:2906371) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay/plugin/scripts/worker-driver.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /data/home/yale/work/quay/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)

- run_id：wk-prod-anchor