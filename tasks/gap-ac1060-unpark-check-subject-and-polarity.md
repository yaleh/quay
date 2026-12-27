---
id: gap-ac1060-unpark-check-subject-and-polarity
title: AC-1060 的真实主体与极性：parking recheck 识别 `## Unpark`，且 unpark check 的 exit 0
  只能是阻塞已解除
status: ready
labels:
  - gap
  - goal926
  - mechanism
parent: null
children: []
extra:
  schema: plan
  goal: GOAL-926
---
**type:** plan

## Context

2026-12-27 人裁：AC-1060 选 **(1) 补真实检查**，不把 `no-unpark-check` 立为合法终态。重取读数（`needs-human-parking-recheck.ts --root /data/home/yale/work/quay --json`，2026-12-27）显示主体其实已经存在：两个 meta-call 任务各有一条真实 `## Unpark` 检查，当前 `unpark-still-blocked:2`；`tasks/gap-meta-rundraftcommitmentreadingpass.md` 的检查是反向的（exit 0 表示仍然 PARKED），被判 `not-evaluated`；其余 `no-unpark-check:3`。本任务落 **生产脚本**（merge target = develop，不合并 GOAL-926 分支），只修读取器与测试，并保留一个长期存活的真实主体。⛔ 用户明示 `tasks/gap-meta-rundraftcommitmentreadingpass.md` 不动：本任务不修改它的任务体。

## Proposal

在 2026-12-27 人裁 (1) 下，本任务修生产 `needs-human-parking-recheck.ts` 的 `## Unpark` 读取与极性判定，并保留一个长期 PARKED 任务上的真实、可假 unpark 检查；不触碰 `tasks/gap-meta-rundraftcommitmentreadingpass.md`，不合并 GOAL-926。

## Plan

1. **先取读数**：`needs-human-parking-recheck.ts --json`，记录 `parked.counts` 与 `parked.tasks`（当前 `unpark-still-blocked:2 / no-unpark-check:3 / not-evaluated:1`）；确认两个 meta-call 任务的 `## Unpark` 声明被 `readUnparkDeclaration` 识别，且它们的命令是 `grep -q '^## 人的裁定' … && echo ruled`。
2. **修读取器**：在 `needs-human-parking-recheck.ts` 中把 `## Unpark` 块的识别/极性判定收紧到「exit 0 必须只在阻塞解除时成立」：反向检查（exit 0 = still-parked，marker 移除后 exit 1）必须落 `not-evaluated` 并带方向说明（现有逻辑已覆盖 `tasks/gap-meta-rundraftcommitmentreadingpass.md`；补一条可操作的 note/分类，使它不再与 `no-unpark-check` 同形）。
3. **保留一个长期主体**：在 `tasks/gap-prompt-compact-pilot.md` 或 `tasks/gap-prompt-compact-real-retry-observation.md` 二者之一（选一个仍 PARKED、其阻塞条件可机械判定的）加一条真实、可取的 unpark 检查；该检查在阻塞仍成立时 exit 非 0，在阻塞解除后 exit 0。⛔ 不选 `tasks/gap-meta-rundraftcommitmentreadingpass.md`，⛔ 不改它的检查。
4. **测试**：扩 `plugin/test/needs-human-parking-recheck.test.mjs`，覆盖四态 + 反向检查 + `## Unpark` 两种书写形态；`node --test` 全绿，并贴一个变异臂（去掉 marker-removal 复核）转红。
5. **收尾读数**：重跑 recheck，贴 `parked.counts` 与至少一个真实主体的 `command` / `state` / `exitCode` / `output`。

## AC

- [ ] AC1｜主体存在且可取假（机械）：改后 `needs-human-parking-recheck.ts --json` 的 `parked.counts` 中 `unpark-still-blocked + unpark-passed >= 1`，且至少一条 `tasks[]` 条目带非空 `command`、`state` ∈ {`unpark-still-blocked`,`unpark-passed`}、`exitCode` 与 `output` 可读；贴该条原文与它所在任务 ID。
- [ ] AC2｜反向检查不得冒充 pass（负控制）：对一个「exit 0 = 仍然 PARKED」的检查（可用 fixture 或 `tasks/gap-meta-rundraftcommitmentreadingpass.md` 的现有声明，只读），recheck 必须给 `not-evaluated` 且 note 指明「exit 0 是 still-parked，marker 移除后 exit 1」；⛔ 不得给 `unpark-passed`，⛔ 不得给 `unpark-still-blocked`（无判决）。贴该条 JSON。
- [ ] AC3｜真实主体在阻塞期间为红、解除后为绿：对第 3 步选定的任务，贴 (i) 当前命令 exit 非 0（阻塞成立）与 (ii) 在去掉阻塞条件（或写入裁定）的副本上 exit 0；两臂必须是真实命令，⛔ 不按字面回显。若选定的任务是 todo+PARKED，允许用副本演示，但必须在任务体里写明该检查的真实声明。
- [ ] AC4｜读取器测试可绿且可假：`node --test plugin/test/needs-human-parking-recheck.test.mjs` exit 0、`fail 0`；贴变异臂（把 marker-removal 复核删掉）⇒ 同一测试 exit 1，并贴失败断言行。
- [ ] AC5｜边界：`git diff --name-only` 只含本任务 Touches；`git diff --name-only -- tasks/gap-meta-rundraftcommitmentreadingpass.md` 为空；AC-1060 的 `criterion` / `expect` 零改动（`git diff -U0 -- goals/` 为空）；⛔ 不 merge `goal/GOAL-926` 到 develop。贴三条读数。

## DoD

真实落地 = 生产 `needs-human-parking-recheck.ts` 能读 `## Unpark` 并把反向检查判为 `not-evaluated`，至少一个长期 PARKED 任务带一条真实、可假的 unpark 检查（阻塞期间红、解除后绿），测试可绿且可假，且未触碰 `tasks/gap-meta-rundraftcommitmentreadingpass.md`、未改 AC-1060 判据、未合并 GOAL-926。⛔ 不以「fixture 绿」单独算；⛔ 不以「把 no-unpark-check 记成合法终态」算。

## Touches

- plugin/scripts/needs-human-parking-recheck.ts
- plugin/test/needs-human-parking-recheck.test.mjs
- tasks/gap-prompt-compact-pilot.md
- tasks/gap-prompt-compact-real-retry-observation.md
- tasks/gap-ac1060-unpark-check-subject-and-polarity.md
