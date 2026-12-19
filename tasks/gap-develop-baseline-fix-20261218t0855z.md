---
id: gap-develop-baseline-fix-20261218t0855z
title: develop 基线连续 2 次非 clean（1857 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 8797dbdd62803551244f4d035e9571a7eb598425
  nonCleanSince: 2026-12-18T08:55:05.000Z
  consecutiveNonClean: 2
  ageMinutes: 1857
  state: reds
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-18T08:55:05.000Z`，年龄 1857 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=8797dbdd62803551244f4d035e9571a7eb598425，evaluatedAt=2026-12-19T15:52:09.129Z）：
- `plugin/test/worker-driver-resident-s07.test.mjs::gap-conflict-mechanical-resolver-not-wired AC2 (负臂, 逐字计数 0) — the machine-decidable hand-run instructions are gone; the JUDGING rules survive` (files: plugin/test/worker-driver-resident-s07.test.mjs; firstSeen 2026-12-19T15:52:09.129Z)
- `plugin/test/worker-driver-resident-s07.test.mjs::gap-fan-in-continue-resolution-dual-copy-and-ff-not-fast-forward — AC1/AC2/AC3/AC4 (能取假): buildContinueWorkerPrompt teaches dual-copy byte-identical sync / ff re-merge / modify-delete deletion-side` (files: plugin/test/worker-driver-resident-s07.test.mjs; firstSeen 2026-12-19T15:52:09.129Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录）
这两条红**不是** worker-driver 的代码缺陷，而是**两条负臂的计数面读错了对象**（硬规则 2：「按位置判定，不按关键词」）。

根因链（每一环都有本轮读数）：
1. `buildContinueWorkerPrompt()` 渲染的 prompt 里嵌着 **kernel 的绝对路径**（`kernelSiblingArgv` 解析出的 `conflict-resolution-rules.ts` 等，同一条路径在 prompt 中出现多次）。
2. 两条负臂判的是「手跑指令消失了没有」，用的却是**裸子串计数** `countOf(p, "byte-identical") === 0`。
3. 于是只要**仓库根的路径本身含这个针**，计数读到的是**路径**而不是指令 ⇒ 负臂红。本轮触发它的正是 worktree 名：任务 id `gap-routine-architecture-analysis-first-json-object-byte-identical-in-3-files` 含 `byte-identical`，而 **task 侧 worktree 与 baseline 侧 worktree（`.baseline-red-<task>-<runId>`）都按任务 id 命名** ⇒ A/B 两侧同时红 ⇒ 记为 `changed-assertion` 并落进 develop 红集。
4. 反证（**同字节、只换路径**）：main checkout 与普通命名 worktree 上同一份 develop 代码读到 0；只有路径含针的 worktree 读到 5。

修法（任务体允许的「改成正确断言」）：`promptText(p)` 在计数前把**仓库根（含 realpath 形态，`/home` 与 `/data/home` 两种都进 prompt）**替换成 `<REPO_ROOT>` 占位符 —— **只抹路径、不抹散文** ⇒ 负臂仍能取假。并加两条**同测试内对照**（硬规则 4 推论三，防「抹掉后恒真」）：只有 kernel 绝对路径时读到 0；同一条针出现在散文里仍读到 1。

同一缺陷的兄弟实例（硬规则 5b：修好一个 ≠ 没有别的）一并改掉：本文件里**全部**裸计数调用点（`git checkout develop` / `byte-identical` / `do NOT take a semantic union` / `do NOT hand-merge the counts` / `RESOLVE_ALL_FLAG` / 两处 `take the develop version (`），不止被基线点名的那两条。**残余面实测**：`countOf(` 这个 helper 全仓库只存在于本文件（`grep -rl 'countOf(' plugin/test/*.mjs` ⇒ 1 个文件）；另有 13 个测试文件用内联 `split().length - 1` 计数，但计的是**源码/判据文本**而非渲染后的 worker prompt，不含可变的 kernel 绝对路径 ⇒ 不暴露在本缺陷下（这是观察，不是阻塞前置）。

## Touches
- tasks/gap-develop-baseline-fix-20261218t0855z.md
- plugin/test/worker-driver-resident-s07.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 暗轴
该轴仍暗,理由:本任务只改一个测试文件的**计数面**（裸子串计数 → 先抹掉仓库根路径再计数），不触碰 packages/ 的依赖结构、没有新增或删除模块边界，因此没有可测的 L_D/L_G 增量。

## 本轮验证记录（2026-12-20，worker）
A/B 在同一台机、同一份 develop 代码上做，唯一变量是「worktree 路径名是否含针」与「是否带本任务修复」：

- **red 臂**（develop 原始代码 + 路径含针的 worktree）⇒ `17 tests / fail 2`，断言签名与载体记录的 **`5 !== 0` 逐字一致**（`AC1: the hand-run byte-identical re-sync instruction is gone` / `rule (3): the hand-run byte-identical re-sync instruction is gone`）。
- **green 臂**（**同一路径**，打上本任务修复后）⇒ `17 pass / 0 fail`。
- **正对照**（非针路径的本任务 worktree）⇒ `17 pass / 0 fail`；`scripts/test.sh plugin/test/worker-driver-resident-s07.test.mjs`（真 suite 入口）⇒ exit 0。
- **负对照**（develop 原始代码 + 非针路径）⇒ `17 pass / 0 fail` ⇒ 证明红只由**路径形态**造成，不是代码回归。

红臂的可重建复现配方（只读、不写仓库）—— 把 `<针>` 换成任意含 `byte-identical` 的目录名即可：
```
git -C /data/home/yale/work/quay worktree add --detach /home/yale/work/quay-worktrees/probe-byte-identical-3-files develop
ln -s /data/home/yale/work/quay/node_modules /home/yale/work/quay-worktrees/probe-byte-identical-3-files/node_modules
cd /home/yale/work/quay-worktrees/probe-byte-identical-3-files \
  && node --no-warnings --experimental-strip-types --test plugin/test/worker-driver-resident-s07.test.mjs   # ⇒ fail 2（修复前）/ 0 fail（修复后）
```

待外部两项的可运行只读复现命令（不写任何东西）：
`node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json --root /data/home/yale/work/quay`
