---
id: gap-meta-accarriergate-2
title: The goal-driver's carrier gate grandfathers zero-link ACs of any age, so
  a newly filed AC is auto-achieved and instantly reddens AC-967
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-967
---
## Finding
`acCarrierGate` returns `unlinked` for zero `goal_ac` links and the I2 flip branch allows `backed || unlinked`, while AC-967's criterion treats zero links as a violation — so the legacy escape hatch ('历史 achieved 记录原样不动') silently applies to ACs born after the rule, as AC-971 was (0 links, activated 08:12:07, achieved 08:16:59).

本轮读数（divergences.AC-967.reason）= `"acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-971->no-linked-task"`，采于 2026-12-12T08:16:41Z，由 meta-driver 机械采集。

## Diagnosis（先查那几条已 done 的任务为何没解决它）
四条命中的 done 任务建的都是**同一套机制**的相邻半边：`gap-goal918-achieved-requires-done-carrier` 立了 `acCarrierGate` + 确定性清退；`gap-goal918-carrier-retreat-prod-shaped-gate` 修好清退写被 P6 激活闸硬拒；`gap-meta-accarriergate` 修 P6 豁免边界（只到 P6、不到 P6b）；`gap-goal-driver-accarriergate-done-literal-canonicalization` 把裸 `"done"` 迁到 `TASK_STATUS.DONE`。
**没有一条给逃生口加过年龄条件**：`unlinked` 从落地起就是「零 link 一律放行」，`goal-ac-carrier-gate.test.mjs` ⑥ 甚至把这个行为写成了「历史负控」。
⇒ 结论：**已有机制在管，缺的是一条作用域条件**，故修 `acCarrierGate` 本体（⛔ 不新建并行机制）。

## Acceptance Criteria
- [x] `node --test plugin/test/goal-ac-carrier-gate-postrule.test.mjs` ⇒ Exit 0 only once a real goal round proves both arms — an AC born after AC-967's activation with zero `goal_ac` links is NOT flipped to `achieved` (and an already-achieved one is retreated to `active`), while a pre-rule zero-link AC still flips.（2026-12-12 落地后实跑：8/8 pass，见 Evidence 第 1 条）

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）—— 双向负控制见 Evidence 第 4 条（删分支 / 过度拦截各红一半，两臂互补）。
- [x] 结论是「已有机制在管、只是缺作用域条件」 ⇒ 修的是 `acCarrierGate`（`unlinked` 加出生条件 + 第五态 `unlinked-postrule`），未新建并行机制（见 Diagnosis）。

## Evidence
每条都可复跑；临时夹具与 numstat 都在 `/tmp`，⛔ 未对生产 store 直接跑轮。
- **判据**：`node --test plugin/test/goal-ac-carrier-gate-postrule.test.mjs` ⇒ tests 8 / pass 8 / fail 0；相邻既有套件 `node --test plugin/test/goal-ac-carrier-gate.test.mjs` ⇒ 10/10 pass（历史行为未被破坏，`backed`/`not-done`/`not-evaluated` 三臂读数逐字不变）。
- **生产读数（本提交后，对全仓 295 条 AC 过同一判定）**：`{unlinked:40, backed:253, not-done:1, unlinked-postrule:1}`。第五态唯一命中 = **AC-971**（正是被报的那条）；27 条 achieved 零 link 历史记录仍是 `unlinked`（原样不动）。
- **真记录·真轮（作用域已生效的直接证据）**：把 `goals/GOAL-918-*.md` + `goals/AC-971-*.md` + 真 `tasks/` 复制到临时根后跑真 goal-store 轮 ⇒ `flips AC-971 = [{id:"AC-971", to:"active", ok:true, reason:"written"}]`，盘上 `status: active`，statusLog 新增一条 `reason: "AC-967: achieved AC born after the rule epoch has no goal_ac links"`。清退在判据 `fail` 时照样发生（载体证据判定，不依赖判据）。
- **负控制（判据能取假，双向）**：① 删掉 postrule 分支（退回旧行为）⇒ ①②⑤⑦b 红、③④ 仍绿；② 改成「零 link 一律 postrule」（过度拦截）⇒ ③④⑦b 红、②⑤ 仍绿。两向互补 ⇒ 判据既不是恒真、也不是恒假。
- **作用域边界（有意留在放行一侧）**：出生时刻不可证（既无 `activatedAt` 也无 `statusLog`，全仓 51 条 achieved 记录是这个形状）仍走历史逃生口 —— 若把不可证判成 post-rule，一次上线就把 51 条历史记录打回 active。该边界由 ④ 臂钉住，并在 `AcCarrierState` 的注释里写明理由与源头（`goal-store write` 只在 active 转换时写 `activatedAt`）。
- **规则纪元不是现读的读数**：`AC_CARRIER_RULE_EPOCH_MS` 钉死为 AC-967 的 `activatedAt`（现读会被 `goal write` 改写 → 批量放行/清退；第三方工作区没有这条记录 → 纪元不可知）。⑥ 臂断言常量 === 仓库里 AC-967 记录的 `activatedAt`（复制单源事实必须有能取假的对照）。

## Dark axis（ADR-007）
- L_D phase-declare --ld-reading（本提交 numstat）: docLines=0 codeLines=368 ratio=0 verdict=PASS
  - 取假边界如实记：diff 里没有任何 `.md` 文件 ⇒ topic 比值的分母侧 docLines=0 结构性成立，这条读数只能证明「没引入文档膨胀」，不能证明依赖结构没变。
  - 依赖结构的直接量（同一次改动的旁证）：`plugin/scripts/goal-driver.ts` 的 import 语句 before=after（本次零新增 import，新函数只消费本文件既有符号），新测试只 import 既有模块 ⇒ 没有新增依赖边，L_D/L_G 的图不被本改动改变。

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-ac-carrier-gate.test.mjs`
- `plugin/test/goal-ac-carrier-gate-postrule.test.mjs`
- `tasks/gap-meta-accarriergate-2.md`