---
id: gap-ac172-criterion-address-retired-goal-store-shim
title: AC-172 判据执行已删 shim（MODULE_NOT_FOUND）——重锚到 core/goal-store.ts 并复位 goal gate
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-172
---
## Proposal

**本轮逐字实测（2026-12-04，主检出 `/data/home/yale/work/quay`；这是直接测量，不是 ledger 尾巴）**

```
$ node packages/quay/bin/quay.js goal gate AC-172 --root . --json
⇒ "verdict": "fail"
   reason="acceptance failed (exit 1) — CAUSE=write-failed — 不传 --status 的写入失败（默认应落 draft）:
   … Error: Cannot find module
   '/data/home/yale/work/quay/packages/quay/src/goal-store.ts' …"
```

**控制臂（同一谓词换到实现的真实落点 ⇒ 保证仍在，死的是仪器）**

```
$ GS=packages/quay/src/core/goal-store.ts; T="$(mktemp -d)"
$ node --no-warnings --experimental-strip-types "$GS" write AC-900 --goal GOAL-900 \
      --title t --criterion 'exit 0' --expect e --origin o --expect-absent --root "$T"
  ⇒ exit 0；`$T/goals/AC-900-t.md` 落盘，记录 "status": "draft"
$ … list --status draft  --root "$T"  ⇒ grep -c '"id": "AC-900"' = 1
$ … list --status active --root "$T"  ⇒ grep -c '"AC-900"'      = 0
```

**负控（证明 `list --status active` 这一半能取假，不是恒真）**

```
$ … write AC-901 … --status active --root "$T"   ⇒ exit 0
$ … list --status active --root "$T" | grep -c '"AC-901"' = 1
$ … list --status draft  --root "$T" | grep -c '"AC-901"' = 0
```

⇒ AC-172 的四段判定（默认落 draft / draft 取得到 / active 取不到 / 失败带 CAUSE）**每半边都能取假**。

**成因（有提交号，不是推测）**：`fb1c1a240`（`refactor(core): delete 10 src-root forwarding shims;
repoint all consumers to src/core`，AC-911）删除了 `packages/quay/src/goal-store.ts`，实现下沉到
`packages/quay/src/core/goal-store.ts`。该提交按 import / 测试 spawn 扫了消费方，**没有扫 goal
criterion 的命令串** —— 判据是数据（`goals/*.md` 的 `criterion:` 块），在代码里 grep 看不见它。

**为什么上一次的修没顶住**：AC-172 的判据在 2026-09-12 改判（`4caeb454e`，
`gap-achieved-ac-rot-invisible-when-ledger-tail-is-stale-pass`）里被重写成今天的 temp-root
fixture 形态，**语义半边改对了**（从「本仓至少一条 GOAL- draft」收敛到「draft 可用 ∧ 默认不激活」），
但**地址半边仍写作 `packages/quay/src/goal-store.ts`**（`git show 4caeb454e^:goals/AC-172-draft-status-real-carrier.md`
逐字可见）。两次修的验收都只读**保证**、从不读**判据自己的地址能否解析** ⇒ AC-911 之后保证没变、
地址变了，而这条 achieved AC 已离开复验域（GOAL-001 非活跃、`longTerm: false`），
故障面 `MODULE_NOT_FOUND` 与「draft 真的不能用了」同形（硬规则 3b：仪器坏伪装成被测量物坏）。

**修法（已裁：不重建 shim）**：重建 `packages/quay/src/goal-store.ts` 与 AC-911 方向相反
（`plugin/scripts/import-graph-check.ts` 的 `retired-shim-file-reappears` fixture 会红）⇒ 只能改判据地址。
取**同模块最小改址**：`packages/quay/src/goal-store.ts` → `packages/quay/src/core/goal-store.ts`；
verb（`write` / `list`）、`--status draft|active`、`--expect-absent`、grep 谓词 `'"id": "AC-900"'` 与
`'"AC-900"'`、5 条 `CAUSE=` 文案、exit 码，以及 `echo "CAUSE=…" >&2; exit 1` 的**同行形态**逐字不动。

**为什么不用文档化 CLI 面（本轮实测，不是偏好）**：AC-188 的在飞任务倾向把同族判据改指
`quay goal <verb>`。对**本条**不成立 —— 本条的 fixture 是裸 `mktemp -d`（无 `.quay/config.yml`），实测：

```
$ node …/quay.js goal write AC-900 … --root "$T"             ⇒ exit 0（写面认 --root）
$ node …/quay.js goal list --status draft --json --root "$T"  ⇒ exit 1
  stderr: no .quay/config.yml found under --root "…" … Point --root at a quay workspace root
$ node …/core/goal-store.ts list --status draft --root "$T"   ⇒ exit 0
```

⇒ CLI 的 **list** 面结构上读不了裸 temp root，而本条判据必须读它。故本条只改到 `core/goal-store.ts`；
⛔ 不把判据改成「先造一个 .quay 工作区再喂 CLI」（那会把 fixture 变重，并掩盖裸 store 的真实可用性）。
CLI write/list 的这条不对称**不在本条范围**（只记录，不修）。

**写面**：criterion 是 store 数据，一律经
`quay goal write AC-172 --criterion <新全文> --origin <先 show 读出、逐字回填> --root <worktree>`
落盘，⛔ 不直接 Edit `goals/*.md` 绕过写面。写后核 `quay goal show AC-172 --json`：`status` 仍
`achieved`、`longTerm` 仍 `false`、`expect`/`origin` 逐字未变
（`packages/quay/src/core/goal-store.ts:767` 的 `nextStatus = status ?? frontmatter.status ?? "draft"`
⇒ 不传 `--status` 不会把 achieved 打回 draft，但这条按实测确认，不按读代码断言）。

<!-- dedup-ref -->
**去重与粒度**：机制级去重 —— `grep -l '^goal_ac: *AC-172' tasks/*.md` = 0 命中（无 todo/ready/needs-human，
也无 done 认领本条）；同机制前例 `gap-ac171-criterion-address-retired-goal-store-shim`（todo）、
`gap-ac174-criterion-address-retired-goal-store-shim`（ready）、
`gap-ac188-criterion-exec-paths-dead-and-carriers-frozen`（ready）各认领**自己的** AC，驱动按 top-level
`goal_ac` 判重 ⇒ AC-172 必须有自己的任务才能闭环。AC-188 的任务把
`goals/AC-172-draft-status-real-carrier.md` 列进 Touches 并在其 12 条清扫名单里：若它先落地并已改好
本条地址，本任务退化为「用**本次执行**的读数复跑 gate + 留痕」，**不重复清扫**；⛔ 也不为抢先而改
其它 11 条（那是它的范围）。
`task-granularity-advice.ts --touches goals/AC-172-draft-status-real-carrier.md --touches
tasks/gap-ac172-criterion-address-retired-goal-store-shim.md --json` → `peers: []`、`mentions: []`、
`substantiveInputs: []`（`goals/` 属非实质路径）。决定：**separate**。

## AC

- [ ] (a) AC-172 判据真的通过：`node packages/quay/bin/quay.js goal gate AC-172 --root <worktree> --json` 输出 `"verdict": "pass"`（贴完整 JSON 原文）。
- [ ] (b) 只改地址、不改语义：用 `CRIT=$(awk '/^criterion: \|/{f=1;next} /^expect:/{f=0} f' goals/AC-172-draft-status-real-carrier.md)` 取判据块后逐条打印读数 —— `grep -c 'packages/quay/src/goal-store\.ts'` = **0**、`grep -c 'packages/quay/src/core/goal-store\.ts'` = **1**、`grep -c 'CAUSE='` = **5**、`grep -c ' >&2; exit 1'` = **5**、`grep -c '"id": "AC-900"'` = **1**（本轮基线：1 / 0 / 5 / 5 / 1）。任一数字与目标不符即判红。
- [ ] (c) 谓词仍能取假（负控，两条读数必须不同）：用改后的同一入口 `packages/quay/src/core/goal-store.ts`，`write AC-901 … --status active --root "$T"` 后 `list --status active | grep -c '"AC-901"'` = **1**、`list --status draft | grep -c '"AC-901"'` = **0**（贴两条；若两条相同即谓词失效，判红）。
- [ ] (d) 失败归因形态未破：`node --no-warnings --experimental-strip-types plugin/scripts/criterion-failure-attribution-check.ts --root <worktree>` exit 0，且判据块里 5 条 `CAUSE=` 的 `exit 1` **仍在同一行**（贴 5 行原文）。
- [ ] (e) 生产载体读两次（硬规则 4c）：改址**前**在同一 worktree 上跑 `goal gate AC-172 --root . --json`（贴 fail 与 `Cannot find module` 原文），改址**后**再跑（贴 pass）。
- [ ] (f) 自检：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac172-criterion-address-retired-goal-store-shim.md` exit 0。

## DoD

- AC-172 在**真实载体** `goals/AC-172-draft-status-real-carrier.md` 上改前/改后各读一次并留痕：`fail`（`Cannot find module …/packages/quay/src/goal-store.ts`）→ `pass`；两次 `goal gate` JSON 原文进任务 Notes（硬规则 4 推论三：判据必须读生产载体）。
- 写面合规：criterion 经 `quay goal write` 落盘（⛔ 不直接 Edit `goals/*.md`），且 `quay goal show AC-172 --json` 的 `status` 仍为 `achieved`、`longTerm` 仍为 `false`、`expect`/`origin` 逐字未变（贴这三个字段的原文）。
- 判据没有被削弱：grep 谓词、5 条 `CAUSE=` 文案、exit 码、`echo … >&2; exit 1` 同行形态逐字保留，diff 里只有地址字面量变化；⛔ 不给判据加豁免名单、不删 `list --status active` 那一半、不把 fixture 换成「一定能过」的形态（那是 gate-gameability）。
- 未重建 shim：`git ls-files packages/quay/src/goal-store.ts` 为空，`plugin/scripts/import-graph-check.ts` 的 retiredShimHits = 0。
- 同族只报不改：贴 `grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` 的读数（本轮基线 **24**）并点名承载清扫的在飞任务；⛔ 不批量替换其它 11 条（避免与 AC-188 的 (e) 冲突）。
- 生产面再评估：合入 develop 后 goal-driver 的下一轮把 AC-172 记为 pass、不再为它立「真缺」任务 —— 只能落地后观察，不作为执行者的勾选项。

## Touches

- goals/AC-172-draft-status-real-carrier.md
- tasks/gap-ac172-criterion-address-retired-goal-store-shim.md

> 本任务只改 goal 记录数据（criterion 地址），不写代码/测试；判据地址解析的**守卫**由在飞的
> `gap-ac188-criterion-exec-paths-dead-and-carriers-frozen` 承载，故 Touches 里没有测试文件。
