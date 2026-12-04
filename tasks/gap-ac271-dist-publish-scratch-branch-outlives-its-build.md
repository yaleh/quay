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

- [ ] AC1 违规 ref 消失且判据在**共享 ref 命名空间**上真绿两次：`git for-each-ref --format='%(refname:short)' 'refs/heads/release-*' 'refs/heads/release/*'` 输出为空，随后 `node packages/quay/bin/quay.js goal gate AC-271` 连跑两次、两次都是 `{"verdict":"pass"}` 且 exit 0；把两次输出贴进任务体。删除前把安全依据三条读数贴进任务体：`git ls-remote --heads origin 'refs/heads/release/*'` 为空、无 worktree 持有该分支、源提交 `11cb6efac` 在 develop 且被 `v0.30.1` 覆盖。
- [ ] AC2 预防臂（publisher 不得把 scratch 分支写进 release 命名空间）：`bash plugin/scripts/publish-dist-branch.sh --branch release/hotfix-probe --no-build`（fixture 仓库，⛔ 不跑 40s 真构建）exit ≠ 0、stderr 带具名 `CAUSE=`，且运行前后 `git for-each-ref refs/heads/release-*` 无新增 ref；反向臂：`<declared-prefix>cut-preflight-artifact-<pid>` 形态（release 切版 preflight 的唯一合法用法）仍被接受——否则等于打断切版。两条都由一条**真跑脚本**的测试覆盖。
- [ ] AC3 收尾臂（janitor 获第三条许可）：同一 fixture 测试里同时断言三态——(a) orphan 发布产物分支（无父提交、commit message 带 `Built by plugin/scripts/publish-dist-branch.sh` 溯源行、不在 `refs/remotes/*`、tree 有 `.claude-plugin/plugin.json` 且**无** `tasks/`）⇒ `finished-via-carrier`，经 `release-branch-finish.sh` 真删（fixture 里 ref 消失、`.quay/release-branch-finish.jsonl` 新增一行）；(b) 对照负臂：tip 是**有历史的未合并提交**的 `release/v0.0.0-nc` ⇒ 仍 `left-alone-no-license`、ref 保留，且 AC-271 criterion 逐字对该 fixture 仍 exit 1（判据没被放宽）；(c) 在飞负臂：分支名带 pid 且该 pid 存活（或该分支在某活 worktree 的 HEAD 上）⇒ 不删，取值与 (b) 可区分。
- [ ] AC4 新许可取值可区分：新值出现在 `JANITOR_LICENSE_KINDS` 与 `--vocabulary-json` 输出里，且与 `form=`（`none/merged/tagged/cut`）取值无交集；`plugin/test/release-branch-janitor.test.mjs` 的词汇守卫 exit 0。
- [ ] AC5 仪器失败不与「已收尾」同形：当远端 ref 表或 publisher 溯源**读不出**时，janitor 必须走 `instrument-failure`（exit 2 + 具名 `CAUSE=`），⛔ 不得落到 `finished-via-carrier`；用一条注入读失败的 fixture 验证。
- [ ] AC6 生产载体读数：落地后主检出的一次真实 worker 轮次里，`release/hotfix-0301-reanchor-2463269` 的 `release_branch_janitor` 读数为 `finished-via-carrier`（或该分支已不存在），且 AC-271 在生产 goal gate 上连续两次 pass（待外部）

## DoD

- 代码与测试合入 develop：`git log develop --oneline -1` 可查到本任务的 landing 提交。
- **真实落地而非产物**：AC-271 判据在**共享 ref 命名空间**上 exit 0（连续两次读数）——⛔ 不是「测试里造一个干净 fixture 跑绿」；本任务自己那条违规 ref 必须以**有载体的方式**消失：janitor 在生产轮次里 `finished-via-carrier`（`.quay/worker-round.jsonl` 有行），或经 `release-branch-finish.sh` 在 `.quay/release-branch-finish.jsonl` 留下一行记录。⛔ 不接受无痕迹的 `git branch -D`——那正是 2026-09-19 `release/v0.10.0` 那次「靠运气回绿」的形态。
- 三条负臂（AC3 b/c、AC5）在测试里**先真红过一次再转绿**：把实现退回旧版能看到对应断言失败，把输出贴进任务体。
- 任务体里「为什么前面四次修复没有保住」的逐条对账在落地时保留、不改写。

## Touches

- `plugin/scripts/release-branch-janitor.ts`
- `plugin/scripts/release-branch-finish.sh`
- `plugin/scripts/publish-dist-branch.sh`
- `plugin/test/release-branch-janitor.test.mjs`
- `plugin/test/release-branch-finish.test.mjs`
- `plugin/test/publish-dist-branch.test.mjs`
- `tasks/gap-ac271-dist-publish-scratch-branch-outlives-its-build.md`
