---
id: gap-codex-recover-dispatch-skill-and-routing
title: 新增 quay-recover-dispatch：needs-human → todo/ready 的人触发恢复派发技能 +
  task-operator/execute/drivers 路由
status: ready
labels:
  - gap
  - codex
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-codex-skills-pack-parity-and-install-loop
---
## Proposal

**Finding（2026-12-03）**：Codex 侧没有任何「恢复派发」技能。现有 `plugin/skills/execute/SKILL.md` 只覆盖 `ready → done`（其 gate-check 步在 `ok:false` 时把任务留在 ready 或转 needs-human）；A2V-10 这类 `needs-human → todo/ready` 后交给既有 driver 的恢复路径没有技能承载。Falcon 用户明确要求重发时，Codex 只能靠操作员手工改状态，或误用 `quay-task-operator`（其边界明确禁止 status flip）。

**机制现状（不需要新增产品机制）**：
- `packages/quay/src/kernel/task-transition.ts:132-133` 已声明两条 current 边：`needs-human → todo`（retreat）与 `needs-human → ready`（resolve, actor task_write）。
- `gap-retrystate-needshuman-no-reconcile-with-disk-ready`（done）已修 worker-driver 内存 `retryState.needsHuman` 与磁盘 status 对账：盘上翻回 ready 后，下一轮即可派发，无需重启 driver。
- `gap-needs-human-overloaded-two-populations-one-state` 中人 2026-09-20 裁定「needs-human 本来就不应该有『可机械再入队』的路径」。**本条不复活自动重排**：恢复技能只在人明确要求「重发/恢复」时进入，⛔ 不接 cron、driver、时间或次数触发。
- `gap-codex-plugin-ship-human-facing-skills`（人 2026-10-31）把 `quay-task-operator` 保留为窄职责；本条不改其禁止清单，只在 block 外补路由。

**交付**：新增 `plugin/skills/quay-recover-dispatch/SKILL.md`，并在 `quay-task-operator`、`execute`、`drivers` 三处补路由。技能必须在条件不满足时保持 needs-human、指出缺的外部条件，且永不勾 AC、永不写 done、永不手动启动 worker。

## Plan

1. 新增 `plugin/skills/quay-recover-dispatch/SKILL.md`，正文含 7 步：读状态/阻塞原因/driver 状态；gate 拒绝分诊；就绪三态；CAS 写；交给既有 driver；翻完即停；记录。
2. 分诊规则写清：真 AC 未满足 vs 误判（stale 读数、`task_check` 与 fan-in gate 解析差异、`（待外部）`、worktree 旧副本）；误判只报告机制缺陷，⛔ 不勾 AC、不写 done。
3. CAS：`task_write` 带 `expectedStatus`；原 ready 且条件满足 → `ready`；需重新 author/晋升 → `todo`；阻塞仍在 → 保持 `needs-human` 并列出缺失条件。写入前重读，stale 即拒绝。
4. 交给既有 driver：不启动 worker；driver 不在只报告，并指向 `$quay-drivers`，但不替人启动。
5. 在 `plugin/skills/quay-task-operator/SKILL.md` 加 `## Routing`（禁止清单不动）：实现/验证 → `$quay-execute`；重发/恢复 → `$quay-recover-dispatch`。
6. 在 `plugin/skills/execute/SKILL.md` 的 gate-check 附近补：任务不是 ready → `$quay-recover-dispatch`；gate 拒绝先分诊，不 force done。
7. 在 `plugin/skills/drivers/SKILL.md` 补一句：恢复派发不需要启动 driver；已在跑的 driver 会接 ready 任务。
8. 新增 `plugin/test/quay-recover-dispatch-contract.test.mjs`：按位置断言 7 步、CAS、不启动 worker、不写 done、不勾 AC、路由三处存在；负控：改写一个版本加入 `start-drivers`/`status: done`/tick AC ⇒ 判红。
9. 跑 `agents-claude-drift-check.ts` 与 `scripts/test.sh --for-task ...`。

## Acceptance Criteria

- [x] AC1（技能存在且按位置）`plugin/skills/quay-recover-dispatch/SKILL.md`（131 行）存在，七项逐项位置断言（`plugin/test/quay-recover-dispatch-contract.test.mjs`，按 section / 编号 step 行判定；门内 7/7 ✔）：① 只在人明确要求时进入 — `## Entry condition — human-triggered ONLY` 含 "only when a human explicitly says"，且 cron/driver/time/attempt 四个非触发器全部在该节内；② CAS expectedStatus — `## Steps` 第 4 步 `**cas-write**` 行含 `task_write` + `expectedStatus`（compare-and-swap，并写明 status-only / expectedStatus 才绕过 park guard）；③ 不启动 worker — `## Hard boundaries` 含 "Never start a worker or a driver"，第 5 步 `hand-off-to-existing-driver` 明确交给已在跑的 driver；④ 不写 done — `## Hard boundaries` 含 "Never write `done`"；⑤ 不勾 AC — `## Hard boundaries` 含 "Never tick AC/DoD"；⑥ gate 拒绝分诊 — `## Triage` 表列出 genuine unmet AC / stale reading / `task_check` 与 fan-in parser 差异 / `（待外部）` / future-round 五族；⑦ 保持 needs-human 并列出缺失外部条件 — `## Stay needs-human` 含 "list the missing external conditions"，`STILL-BLOCKED` 分支不写 status。
- [x] AC2（能取假，CAS）用真实 MCP `task_write` 对 fixture task（disk status=`needs-human`）调用两次：① stale `expectedStatus:"todo"` → `isError:true`，structuredContent `{"error":"ConflictError","message":"CAS conflict on cas-fixture: expected status \"todo\" but actual current status is \"needs-human\" — another writer changed it first; refusing to overwrite (write() aborted, nothing written to disk)","id":"cas-fixture","expectedStatus":"todo","actualStatus":"needs-human"}`；② 当前 `expectedStatus:"needs-human"` + `status:"ready"` → `isError:undefined`，structuredContent `{"id":"cas-fixture","status":"ready"}`，随后 `task_get` 读回 `status on disk: ready`。fixture 位于隔离 `QUAY_NATIVE_TASKS_DIR` 临时目录（`quay-native mcp` stdio client），不触碰生产 store。
- [x] AC3（能取假，负控）contract 测试的负控逐条判红并指出违规项：追加 ``To recover, run `quay driver start --kind worker`.`` → stderr `VIOLATION: starts-a-driver: recovery must not start/restart a driver — line 134: To recover, run \`quay driver start --kind worker\`.` + `RED: 1 contract violation(s)` + exit 1；`start-drivers.ts` → `starts-drivers-script`；`status: done` → `writes-done`；`Tick the AC boxes…` → `ticks-ac`；正控：同一未改写副本 → `GREEN` exit 0（门内 AC3 测例 ✔ 152ms）。
- [x] AC4（路由）`quay-task-operator/SKILL.md` 新增 `## Routing`（实现/验证 → `$quay-execute`；重发/恢复 → `$quay-recover-dispatch`；启动 → `$quay-drivers`），`PROHIBITED-AUTONOMOUS-ACTIONS` 块逐条等于原 6 项（contract 测试断言 missing=none / extra=none）；`execute/SKILL.md` 的 `gate-check` 步往下 30 行内出现 `$quay-recover-dispatch` + "Never force `done`" + "never tick an AC"（canonical 副本 `packages/quay-native/skills/execute/SKILL.md` 与其字节一致，`plugin-packaging.test.mjs` 的 single-source 测例 ✔）；`drivers/SKILL.md` 新增 `## Recovery dispatch does not need this skill`（含 `$quay-recover-dispatch` 与 "already running"）。`node --experimental-strip-types scripts/agents-claude-drift-check.ts` → `OK: .agents surface resolves to one canonical contract; no drift.` exit 0。
- [x] AC5（不自动重排）`## Entry condition — human-triggered ONLY` 节内按位置出现 cron / driver / time / attempt 四个非触发器（contract 测试断言它们在该节内，不是"全文件某处出现"），并明写 "no automatic re-enqueue path"；全文 `grep -c needs_human_cause` = 0，未新增枚举或自动再入队路径（无 cron/driver 注册、无 retry 计数）。
- [x] AC6（发布面）`quay-recover-dispatch` 加入 `plugin/codex-skills.json` include；隔离 CODEX_HOME 真实跑 `codex-plugin-package.ts build` + `install`（codex-cli 0.165.0）→ install exit 0，`codex debug prompt-input` 的 renderedSkills（12 项）：`["drivers","execute","extension-point-refactor","loop-driver","quay-directive","quay-file-task","quay-init","quay-native-methodology","quay-recover-dispatch","quay-task-operator","quay-task-to-plan","quay-webui-bootstrap-methodology"]` ⇒ `HAS quay:quay-recover-dispatch: true`；cacheSkills 为同一集合；build 读数 `skills (12): … quay-recover-dispatch …`，`excluded (absent): cold-start manager routines`。
- [x] AC7：`bash scripts/test.sh --for-task gap-codex-recover-dispatch-skill-and-routing --allow-thin` → `EXIT=0`，`ℹ tests 44 / pass 44 / fail 0 / skipped 0`（含 `plugin/test/quay-recover-dispatch-contract.test.mjs` 7/7，`plugin/test/plugin-packaging.test.mjs` 的 15-skill 集合与 execute single-source 测例）。前置：worktree 内 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` 三条 build（dist 为 gitignored 预构建产物）。

## Definition of Done

Codex 有一个可调用的 `quay-recover-dispatch` 技能：人明确要求重发时，它核查状态、阻塞原因与就绪条件；条件满足则按 ABI 做 CAS 状态转换并交给既有 driver，条件不满足则保持 needs-human、指出缺失外部条件；它不勾 AC、不写 done、不启动 worker，且不引入自动重排。`quay-task-operator` 的窄职责保留并新增路由，`execute`/`drivers` 的入口互相指向；契约测试与范围门绿。

## ADR-007 dark-axis record

该轴仍暗,理由:新增技能文档与路由,不新增生产代码依赖结构或包图边,L_D/L_G 无可测结构量。

## Touches

- `plugin/skills/quay-recover-dispatch/SKILL.md` (new)
- `plugin/skills/quay-task-operator/SKILL.md`
- `plugin/skills/execute/SKILL.md`
- `plugin/skills/drivers/SKILL.md`
- `plugin/test/quay-recover-dispatch-contract.test.mjs` (new)
- `plugin/codex-skills.json` (the Codex package include list — AC6's delivery face: without the entry the published package cannot render `quay:quay-recover-dispatch`)
- `plugin/test/plugin-packaging.test.mjs` (its exact on-disk skill-directory set must gain the new skill)
- `packages/quay-native/skills/execute/SKILL.md` (the canonical source of the bundled `execute` skill — the routing edit must be byte-identical here, enforced by plugin-packaging.test.mjs)
- `tasks/gap-codex-recover-dispatch-skill-and-routing.md`
