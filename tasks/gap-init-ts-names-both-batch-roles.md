---
id: gap-init-ts-names-both-batch-roles
title: 让 packages/quay/src/init.ts 显式点名两个 batch-job role，使 AC-1013 的 init 入口存在性检查转绿
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1013
---
## Proposal

AC-1013 是仍活跃的 GOAL-923 的一条已 `achieved` 判据。本轮 driver 直接重跑它的 criterion 得 exit 1：`UNMET: role carrier/init generator missing packages/quay/src/init.ts:report-synthesizer`。它声称的修复者 `gap-semantic-report-roles-carrier` 与 `gap-meta-requestedroleset` 都已是 `done` —— 即该 criterion 现在为假，而没有任何 todo/ready/needs-human 任务持有它（本次立案前已按 `goal_ac: AC-1013` 全库核对：仅上述两个 done 任务，无在飞重复）。

**为什么早先的修复没有保持**（实测，非推测）：
- criterion 对 `packages/quay/src/init.ts` 做两个 role 字面量的 `includes` 检查。
- `semantic-extractor` 在 init.ts 里只活在一段 carrier-upgrade 注释中（`git blame` → `ad5902565`，当时只举了这一个 role 作例子）。
- 随后 `69c3bb1e9`（"extract profiles-carrier seam out of init.ts"，3543→3079 行）把 profile 模板搬到 `packages/quay/src/init/profiles-carrier.ts`；两个 role 的真实模板字面量随之离开 `init.ts`（现在在 `profiles-carrier.ts:162-167`）。`report-synthesizer` 于是不在 `init.ts` 中出现任何一次。
- 载体本身没坏：shipped `plugin/.quay/profiles.yml:93-98` 与 `profiles-carrier.ts` 都声明两个 role；witness `plugin/test/profiles-role-coverage-check.test.mjs` 当前 15/15 全绿。坏的只是「init 入口文件是否显式点名它保证的两个 role」这一条字面读数。

**本任务做什么**：让 `packages/quay/src/init.ts` 显式点名它保证的两个 batch-job role。
1. 把 S5 carrier-upgrade 契约注释从只举例 `semantic-extractor` 改为同时点名 `semantic-extractor` 与 `report-synthesizer` —— 这是事实：`upgradeProfilesCarrier` 补的就是这两个 batch-job role（模板与 addedRoles 都是这两个）。
2. 在 witness 测试里加一条持久断言：`packages/quay/src/init.ts` 必须同时包含两个 role 字面量 —— 把「入口显式点名」从「靠 criterion 每轮偶然取到」变成一条长期可测的 case。

⛔ 不修改、不 re-anchor、不弱化 AC-1013 的 criterion；不把模板搬回 `init.ts`（seam 抽取是有意的，回搬会重造 god module）。本任务只补 init 入口的显式点名，不动生成逻辑与生产行为。

<!-- dedup-ref -->
粒度决定：**separate**。开放任务 `gap-semantic-report-plane-docs`（todo）的 Touches 也声明了 `packages/quay/src/init.ts`，但它是 GOAL-923 S6 的文档任务、depends_on 里仍有未 done 条目、尚未调度；把本修复并进去会让 AC-1013 长期保持红。两者由调度器按 Touches 串行，不产生并发冲突。

## Acceptance Criteria

- [x] `node -e "const fs=require('fs');const i=fs.readFileSync('packages/quay/src/init.ts','utf8');for(const r of ['semantic-extractor','report-synthesizer'])if(!i.includes(r)){console.error('missing '+r);process.exit(1)}"` exit 0。
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1013 --json` exit 0（criterion 全链路：init 入口角色存在性 + shipped carrier 存在性 + witness 绿）。
- [x] `node --test --test-reporter=tap plugin/test/profiles-role-coverage-check.test.mjs` exit 0，且该测试新增一条读取 `packages/quay/src/init.ts` 的断言，对 `semantic-extractor` 与 `report-synthesizer` 都断言存在。
- [x] `grep -n "report-synthesizer" packages/quay/src/init.ts` 至少命中一行，且该行属于 S5 carrier-upgrade 契约注释（不是孤立装饰）。

## DoD

- [x] 真跑 `quay goal gate AC-1013` 读到 exit 0：本轮实际取到绿，而不是断言它「应当」绿。
- [x] 负臂可复现：删掉 `init.ts` 中任一 role 字面量后，新增的 witness 断言失败（证明绿由本次修复造成，而非测试本来就不看它）。
- [x] 生产面不变：`quay init` 的 profiles 输出与 `profiles-carrier.ts` 均未改动；变化的只有 init 入口注释与 witness 断言。
- [x] 不修改 AC-1013 的 criterion 文本、`expect` 或状态；不新增 driver kind、不改模型/权限/并发。

## ADR-007 dark-axis record

该轴仍暗,理由:本任务只改 init 入口注释与 witness 断言，未新增/删除模块或依赖边，L_D/L_G 无新读数可取。

## Touches

- packages/quay/src/init.ts
- plugin/test/profiles-role-coverage-check.test.mjs
- tasks/gap-init-ts-names-both-batch-roles.md
