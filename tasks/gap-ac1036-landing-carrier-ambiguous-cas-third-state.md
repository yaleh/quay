---
id: gap-ac1036-landing-carrier-ambiguous-cas-third-state
title: AC-1036 载体把 CAS 传输未知（ambiguous）当围栏失败：同一 treeSha 既绿又红；给 ambiguous
  留可核对的第三态（读回 canonical ref）+ 注入式确定臂，负臂仍须能红
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1036
---
**type:** proposal

## Proposal

**结论**：AC-1036 的 criterion 在**同一棵树**上既绿又红——取值不是树的函数。红的那一次不是围栏失效，而是载体把「CAS 传输未知（`ambiguous`）」当成了围栏失败。修法：给 `ambiguous` 留一个**可核对的第三态**（读回 canonical ledger ref，与捕获的 revision 比对），并用注入式**确定**臂把 `ambiguous` 分支离线验一遍；负臂必须仍然能红。

### 证据（只读，主检出 author + evaluation root）

1. 判据由 `makeGoalGate` 跑（`packages/quay/src/gate/factories/goal.ts:43-44`），cwd = workspaceRoot，evaluationRoot = `/data/home/yale/work/quay-worktrees/goal-GOAL-926`（分支 `goal/GOAL-926`）。
2. `.quay/gate-events.jsonl` 里 AC-1036 的 `treeSha` 恒为 `61f4081d7b…`，但：
   - `2026-12-22T15:35:42Z` pass
   - `2026-12-22T15:50:16Z` **fail**：`actual: 'ambiguous'` / `expected: 'contended'`，位置 `plugin/test/claim-fenced-landing.test.mjs:450:12`
   - `2026-12-22T15:54:29Z` pass
   ⇒ 两次 pass 与一次 fail 共用同一个 treeSha。
3. `plugin/test/claim-fenced-landing.test.mjs:450` 是 AC4 臂的 `assert.equal(recA.cas, "contended", …)`；`:464` 同样要求「恰好一次 contended」。
4. `cas` 的五值来自 `classifyPushResult`（`plugin/scripts/claim-task.ts:391-399`）：`ambiguous` **按设计**表示「交换在请求可能已生效之后中断」（hung up / RPC failed / early EOF / timeout / 5xx），以及任何无法正面归类的文本。本机实测：真实 stale-lease 拒绝的文本是 `! HEAD:refs/heads/quay/claim-ledger [rejected] (stale info)`（stdout，`--porcelain`），正确落到 `contended` ⇒ 15:50 那次 `ambiguous` 不是分类缺陷，是宿主层面的传输中断（本仓库已知的 OOM / 负载窗口足以把 `git-receive-pack` 打断成 early EOF）。
5. 生产侧处置是对的：`packages/quay/src/fan-in/ff-merge.ts:1242-1250` 把 `ambiguous` 映射成 `verdict=unverifiable / stance=refuse / reason=unverifiable:claim-landing-cas-ambiguous / code 5`——不能确认就不落地。**红的是载体，不是机制**：围栏守住了，判据却红了。
6. 上一张 `gap-ac1036-fan-in-landing-claim-generation-fence`（done）没守住的原因：它把载体从 134 行重写成 682 行真实围栏 + 真实交错（8 个 test），但 AC4 仍按**二值**断言（另一次必须字面 `contended`），输出词表里没有「未评估」这一态 ⇒ 无法区分「查过且拒绝」与「没查成」（硬规则 3/3b 的原形）。

### 载体判别（两个落点内容不同）

| ref | 行数 | `test(` 数 |
|---|---|---|
| `develop` | 134 | 4（旧的「未接线 inventory」，/d 臂断言无消费者）|
| `goal/GOAL-926` | 682 | 8（真实围栏 + 真实交错）|

判据在 evaluation root（`goal/GOAL-926`）上读 **682 行**版本。⛔ 不要在 develop 的 134 行旧载体上改（那会把 AC-1036 的真实围栏删掉）：任务 worktree 里先 `git merge goal/GOAL-926`，再确认 `grep -cE '^test\(' plugin/test/claim-fenced-landing.test.mjs` = **8**。

<!-- dedup-ref -->
本任务与 `gap-goal926-exit-conditions-effectiveness-prerequisite`（needs-human）同区域但机制不同：那张测的是 goal 充分性判据的退出条件，本任务测的是 AC-1036 载体对 `ambiguous` 的取值。粒度建议（`task-granularity-advice.ts`，Touches = 下列两文件）：`peers: []`、`mentions: []`，无 merge 候选；`perFile` 显示 `plugin/scripts/claim-task.ts` 已落地 7 张任务（rework 磁体）⇒ 改动优先落在载体，除非 AC3 真的证出分类缺口。

## AC

- [x] AC0（认对 base）：任务 worktree 里 `git merge goal/GOAL-926` 之后，`grep -cE '^test\(' plugin/test/claim-fenced-landing.test.mjs` = **8**，`wc -l` ≥ 682。两条读数贴进提交；若读到 4（develop 旧载体）⇒ 停，先修 base。
- [x] AC1（确定 `ambiguous` 臂）：新增一个把 `claimLanding.authorize` 注入成恒 `"ambiguous"` 的臂（注入点 `plugin/test/claim-fenced-landing.test.mjs:249-252`），断言：`ff.code === 5`、ff 记录 `cas==='ambiguous'`、`verdict==='unverifiable'`、`stance==='refuse'`、`reason==='unverifiable:claim-landing-cas-ambiguous'`、`develop` 前后 sha 相同。该臂名字面含 `ambiguous`（不要带括号：`--test-name-pattern` 是正则），并以 `node --test --test-name-pattern ambiguous plugin/test/claim-fenced-landing.test.mjs` 单独跑绿——贴出 pass 计数行与该臂的 `t.diagnostic`。
- [x] AC2（真实交错臂：容忍 + 核对，不降可证伪性）：AC4 的 owner A 侧改成**枚举 + 读回**：`cas==='contended'` 直接接受；`cas==='ambiguous'` 时**必须**重新读回 `git ls-remote --heads <shared> refs/heads/quay/claim-ledger` 与 `revA` 比对，相等才接受（相等 = 本方没有写入），不等 ⇒ 红并打印读回值。其他取值（`applied`/`definite-failure`/`not-applicable`）⇒ 红。`develop` 逐字不变、`ffA.code===5` 两条始终断言。同时 `:464` 的「恰好一次 contended」改为「恰好一次**非 applied**，且其取值 ∈ {contended, ambiguous-已核对}」。把该臂的 `t.diagnostic`（含 `cas=`、`reconciledLedger=`、`develop.unchanged=`）贴进提交。
- [x] AC3（分类器对现实的钉子，两值都要出现）：新增 hermetic 臂：真起 bare remote，用真实 `git push --porcelain --force-with-lease=…:<staleOid>` 造一次 stale-lease 拒绝，把该文本喂给 `classifyPushResult` 断言 `=== 'contended'`；再用一段 `remote end hung up` 文本断言 `=== 'ambiguous'`。同一臂里两个值都断言（缺一即恒真）。贴出该臂 pass 行。
- [x] AC4（负臂仍在，证明放宽没放空）：把注入的 `authorize` 改成恒 `'applied'` 后，AC2 那一条必须**红**；贴出负控制输出（含失败断言原文与 `fail` 计数），然后恢复注入并复跑绿。
- [x] AC5（稳定性读数）：在 AC0 的 base 上连续跑 5 次 `node --test plugin/test/claim-fenced-landing.test.mjs`，5/5 exit 0；贴 `pass=N fail=M` 与 5 次的退出码。
- [x] AC6（判据本体）：`node --test plugin/test/claim-fenced-landing.test.mjs` exit 0（≥9 个 test，`fail 0`）。

## Touches

- plugin/test/claim-fenced-landing.test.mjs（载体本体：AC1/AC2/AC3/AC4 的臂）
- plugin/scripts/claim-task.ts（**仅在 AC3 证出分类缺口时**：`CONTENDED_RE` / `AMBIGUOUS_RE` 补齐；否则不改）
- tasks/gap-ac1036-landing-carrier-ambiguous-cas-third-state.md（自身：勾 AC + 贴证据）

## DoD

- AC0–AC6 每条都有**当轮实际执行**的输出贴在本任务体里（不是计划、不是旧转录），负臂红与正臂绿并列可见。
- 载体改动可从 `goal/GOAL-926` 读到：`git show goal/GOAL-926:plugin/test/claim-fenced-landing.test.mjs | grep -cE '^test\('` ≥ 9（fan-in 由 driver 机械完成；执行者提供 `git rev-parse HEAD` 与 `git log --oneline -3` 作为定位证据）。
- AC-1036 的 criterion 在 AC0 认出的 base 上重跑绿：`node --test plugin/test/claim-fenced-landing.test.mjs` exit 0；fan-in 之后 evaluation root 上的同一条命令由 driver/下一轮核对（执行者不代写这一步的读数）。
- 若完成窗口内 `ambiguous` 又真的发生一次，把它作为**证据**贴出（含完整 reason 尾部、读回值），而不是重跑掩盖；判据没有在本任务 HEAD 上绿之前不得声称 done。

## Evidence（本轮实际执行输出，逐条对应）

### AC0 — 认对 base
- `git worktree add -b task/gap-ac1036-landing-carrier-ambiguous-cas-third-state <wt> goal/GOAL-926` → `HEAD is now at 61e3a876c`
- `grep -cE '^test\(' plugin/test/claim-fenced-landing.test.mjs` → **8**；`wc -l` → **682**
- 同 worktree 再 `git merge --no-edit develop`（`dd49b89e4`），两条读数仍为 **8** / **682**（develop 侧 134 行旧载体没有进来）。

### AC1 — 注入恒 `ambiguous` 的确定臂（新臂 AC8）
`node --test --test-name-pattern ambiguous plugin/test/claim-fenced-landing.test.mjs` → exit **0**
```
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ skipped 0
ℹ AC8 ambiguous-injected code=5 landedSha=null cas=ambiguous verdict=unverifiable stance=refuse reason=unverifiable:claim-landing-cas-ambiguous expectedRevision=806d794f39ed8a4dc58afb63217fe98b7c11d7e2 develop.before=3e4ca434bf28f2c52219e6936bc3bfc3701cca60 develop.after=3e4ca434bf28f2c52219e6936bc3bfc3701cca60 unchanged=true
```
臂内断言：`ff.code===5`、`ff.landedSha===null`、`develop` 前后 sha 相同、carrier `cas==='ambiguous'` / `verdict==='unverifiable'` / `stance==='refuse'` / `reason==='unverifiable:claim-landing-cas-ambiguous'` / `code===5` / `expectedRevision===capture.revision`。注入点 = `runFf(..., { authorize })`（原 `plugin/test/claim-fenced-landing.test.mjs:249-252` 的 `claimLanding.authorize`）。

### AC2 — 交错臂改为枚举 + 读回（原 AC4 臂）
`node --test plugin/test/claim-fenced-landing.test.mjs` 该臂 `t.diagnostic` 原文：
```
ℹ AC4 A: ledgerRevision=9ad46e31ca3a51a11b915751d28e678600112d5b preAttemptLedger=1c850af037e0984c5388395b4bba672193cbb3a1 cas=contended code=5 develop.unchanged=true develop.before=efecc89ed89afdd5615f807bc68d2547362b3a2b develop.afterA=efecc89ed89afdd5615f807bc68d2547362b3a2b reconciledLedger=(not-needed) | B: ledgerRevision=1c850af037e0984c5388395b4bba672193cbb3a1 cas=applied code=0 | applied=1 nonApplied=["contended"]
```
- 枚举：`contended` 直接接受；`ambiguous` **必须先读回** —— `ledgerRefOid` 即 `git -C <repo> ls-remote --heads <shared> refs/heads/quay/claim-ledger`，读回值必须仍是**尝试前已观测过**的 revision（本臂 `revA` 或捕获后 reclaim 出来的 `revB`）；CAS 若真 applied 会**新建** commit，故「tip 仍是尝试前见过的 revision」= 本方没有写入。不等 ⇒ 红并打印读回值；`applied` / `definite-failure` / `not-applicable` ⇒ 红（`applied` 还会先被 `ffA.code===5` 打红）。
- `:464` 由「恰好一次 contended」改为「恰好一次**非 applied**，且其取值 ∈ {`contended`, `ambiguous`-已核对}」：本跑 `notApplied=["contended"]`。
- `develop` 逐字不变：`develop.before === develop.afterA === efecc89e…`；`ffA.code===5` 始终断言。

### AC3 — 分类器对现实两值都钉住（新臂 AC9）
```
ℹ AC9 realStaleLease status=1 text="To /tmp/claimfence-ac9-classify-…/bare.git | !	…:refs/heads/quay/claim-ledger	[rejected] (stale info) | Done" cas=contended | hungUp cas=ambiguous | applied-control=applied
```
真实 bare remote 上 `git push --porcelain --force-with-lease=refs/heads/quay/claim-ledger:<staleOid>` 的真实拒绝文本 ⇒ `classifyPushResult === 'contended'`；`remote end hung up` 文本 ⇒ `=== 'ambiguous'`；两值同臂。⇒ **分类缺口不存在：`plugin/scripts/claim-task.ts` 本轮未改动。**

### AC4 — 负臂仍在（放宽没有放空）
把 AC4 臂的注入改为恒 `'applied'` 后，`node --test --test-name-pattern AC4 plugin/test/claim-fenced-landing.test.mjs` → exit **1**：
```
✖ AC4 — 线性化点在 ledger CAS 上：两个 owner 交错落地，只有一次 CAS 成功、另一次 contended（TOCTOU 被拒）
ℹ tests 1
ℹ pass 0
ℹ fail 1
  AssertionError [ERR_ASSERTION]: owner A must be refused by the CAS (got 0: )
  0 !== 5
      at TestContext.<anonymous> (…/plugin/test/claim-fenced-landing.test.mjs:463:12)
```
随后恢复注入并复跑：AC5/AC6 的 5 连跑全绿。

### AC5 — 稳定性
`node --test plugin/test/claim-fenced-landing.test.mjs` 连跑 5 次：
```
run#1 exit=0 ℹ tests 10 ℹ pass 10 ℹ fail 0
run#2 exit=0 ℹ tests 10 ℹ pass 10 ℹ fail 0
run#3 exit=0 ℹ tests 10 ℹ pass 10 ℹ fail 0
run#4 exit=0 ℹ tests 10 ℹ pass 10 ℹ fail 0
run#5 exit=0 ℹ tests 10 ℹ pass 10 ℹ fail 0
```

### AC6 — 判据本体
`node --test plugin/test/claim-fenced-landing.test.mjs` → exit **0**，`tests 10 / pass 10 / fail 0`（≥9，`fail 0`）。

### DoD — 落地定位
- 载体提交在 `task/gap-ac1036-landing-carrier-ambiguous-cas-third-state` 上：`9dcb384aa`（carrier 改动）、`dd49b89e4`（catch-up merge develop）、`61e3a876c`（base = goal/GOAL-926）。
- 本任务只改 `plugin/test/claim-fenced-landing.test.mjs`（+ 自身任务文件）；未改 `plugin/scripts/claim-task.ts`。
- fan-in 之后 `goal/GOAL-926` 上应由 driver 机械核对（执行者不代写该步读数）。

**ADR-007 暗轴（L_D 直接读数，数值不是 prose）**

- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 violations=0 (files=775, edges=2457, value 2237 / type 220)
  ← 本任务 HEAD 上实跑 `node --experimental-strip-types plugin/scripts/import-graph-check.ts --root <wt>`，PASS（`retiredShimHits=0`、`gateLayerViolations=0`）
