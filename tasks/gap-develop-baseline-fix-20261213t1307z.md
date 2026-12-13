---
id: gap-develop-baseline-fix-20261213t1307z
title: develop 基线连续 2 次非 clean（270 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: d9381c0162af0826f927d720437033d8cb4e7d24
  nonCleanSince: 2026-12-13T13:07:03.396Z
  consecutiveNonClean: 2
  ageMinutes: 270
  state: reds
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-13T13:07:03.396Z`，年龄 270 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=d9381c0162af0826f927d720437033d8cb4e7d24，evaluatedAt=2026-12-13T17:37:32.382Z）：
- `plugin/test/select-tests-for-touches.test.mjs::AC3 — the REAL repo: declared + exempt = detected, 0 unclassified (--scan-scope-audit)` (files: plugin/test/select-tests-for-touches.test.mjs; firstSeen 2026-12-13T13:07:03.396Z)

**根因（本轮在 worktree 实测）**：`plugin/test/ac979-carrier-measurement-witness.test.mjs` 是一个 scan-type test —— 它的 `loadAc979Criterion()` 用 `fs.readdirSync(path.join(REPO_ROOT, "goals"))` 从 LIVE `goals/` store 里找唯一的 `AC-979-*.md` 记录（并要求恰好 1 个）。该文件随 `2c4d7fe9c` 落地时没有同步在 `plugin/scripts/scan-scope-declarations.json` 的 `goals/` 声明里登记，于是 `--scan-scope-audit` 的完备性半边（`declared + exempt = detected`，硬规则 5b）报出 `unclassified: 1` 并 exit 1。红的是**声明数据**，不是 ac979 的断言：该文件自身 9/9 绿。

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

**本轮的修法（声明数据，不是改断言）**：把 `plugin/test/ac979-carrier-measurement-witness.test.mjs` 登记进既有的 `goals/` scope —— 该 scope 已经承载了其它所有「读 LIVE goals/ store」的 ratchet（`ac179`/`ac214`/`ac247`/`ac248`/`ac249`/`ac250`/`ac926` …）。它属于这一族的理由与它们同形：新增一个 `goals/AC-*.md` 就是它 inventory 断言的新输入，而 basename pairing 永远不会把 `goals/AC-*.md` 映射到它。

## Touches
- tasks/gap-develop-baseline-fix-20261213t1307z.md
- plugin/scripts/scan-scope-declarations.json
- plugin/test/select-tests-for-touches.test.mjs

## Evidence
- `node --no-warnings --experimental-strip-types plugin/scripts/select-tests-for-touches.ts --scan-scope-audit --root <worktree>`
  - 修前：detected=50 declared=45 exempt=4 unclassified=1（`plugin/test/ac979-carrier-measurement-witness.test.mjs`）⇒ `FAIL: declared (45) + exempt (4) != detected (50)`，exit 1
  - 修后：detected=50 declared=46 exempt=4 unclassified=0 ⇒ `OK: every scan-type test is declared or exempt`，exit 0
- `node --test --test-reporter=tap plugin/test/select-tests-for-touches.test.mjs` ⇒ `# tests 35 / # pass 35 / # fail 0`
- `node --test --test-reporter=tap plugin/test/ac979-carrier-measurement-witness.test.mjs` ⇒ `# tests 9 / # pass 9 / # fail 0`（红的是声明，ac979 自身从未红）
- 注：两条未勾项的 `（待外部）` 注解此前被内联反引号包住（`` `（待外部）` ``），`isExternalVerificationItem` 的位置判据（注解必须在**裸文本末尾**）读不到 ⇒ 本轮去掉反引号，注解形态改为裸尾。

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿 `（待本任务）`
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 暗轴
- 该轴仍暗,理由:本任务只改 scan-scope 声明数据（把一条既有 scan-type 测试登记进 goals/ scope），不改任何包的依赖结构、不新增模块/抽象，因此没有可支付的 L_D/L_G 读数。

## Blocker

**2026-12-13T18:03:02.182Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: [green exit] the sibling run's namespace is untouched [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor
