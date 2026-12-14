---
id: gap-develop-red-priority-filer-cli-unresolvable-in-consumer-host
title: 第三方宿主无 packages/ 时 develop-red 自动立案必然失败：写死 repo 内 quay-native
  路径，filing-failed 每轮重试
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

2026-12-14T15:32:15Z，claudecodeui 的 `.quay/develop-red-set.json` 逐字读数：
`prioritySignal: {"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":true,"triggeredBy":["consecutiveNonClean"],"at":"2026-12-14T15:32:15.743Z","action":"filing-failed","taskId":null,"reason":"task edit exit 1: … Error: Cannot find module '/data/home/yale/work/claudecodeui/packages/quay-native/bin/quay-native.ts' …"}`，同一载体 `reading: {"state":"reds","consecutiveNonClean":5,"nonCleanSince":"2026-12-14T15:03:46.057Z"}`。
`ls /data/home/yale/work/claudecodeui/tasks | grep '^gap-develop-baseline-fix'` → 零命中。即：阈值越线被正确识别，但自动立基线修复任务从未产出；develop 红最后由 `gap-agy-edit-replacement-containment` 手工重钉 census 收场。

根因（代码级已核）：
- `plugin/scripts/worker-fan-in.ts:2587`（以及 `:6065` 第二处同款）写死 `path.join(root,"packages","quay-native","bin","quay-native.ts")`；消费方工作区没有 `packages/` 树 ⇒ 每次 spawn 都是 MODULE_NOT_FOUND。
- `worker-driver.ts:2022` 只把 `priority.quayNativeCli` 传下去；该字段是**代码注入**（`worker-driver.ts:1929` 的 `quayNativeCli?: string`，无配置键、无默认），生产调用点 `applyDevelopRedObservation({…, priority:{enabled:true}})` 不带它 ⇒ 恒落写死路径。
- `existingDevelopRedPriorityFiling`（`worker-fan-in.ts:2610+`）只在 `action ∈ {filed, already-filed}` 且 `nonCleanSince` 相同的段内去重；`filing-failed` 且 `taskId:null` 不构成任何终止条件 ⇒ 每轮红都重试、永远立不出。

同族漏修（硬规则 5b「修好一处 ≠ 只此一处」）：项目已有单一解析器 `resolveTaskCliEntry(root, kernelPluginRoot)`（`routine-file-gate.ts:1664`，先 `<root>/packages/quay-native/bin/quay-native.ts`，再 `<kernelPluginRoot>/vendor/quay-native/dist/quay-native.js`），是已 done 任务 `gap-probe-routine-kernel-plugin-root-not-passed-third-party-host-filing-fails` 为 **probe 立案**建的；develop-red 这条调用点从未采用它。驱动侧现成 `resolveKernelPluginRoot()`（`driver-kernel-paths.ts:41`），`routine-file-gate.ts` 已被 6 个 plugin 脚本 import（有 `isDirectEntry` 守卫，import 不触发 main）⇒ 复用是安全的。

## Contract

```
measure filer_outcome = `.quay/develop-red-set.json` 的 prioritySignal.action 与 taskId 两个字段
measure filed_task_files = `ls tasks/gap-develop-baseline-fix-*.md | wc -l` 输出的计数
band filer_outcome = 同一连续段：action 由 filing-failed 变 filed、taskId 由 null 变非 null；filed_task_files 由 0 变 ≥1
invariant 无 packages/ 工作区：解析不出必须给独立取值 cli-not-resolvable 且同段不无限重试；解析成功必须复用 resolveTaskCliEntry，⛔ 不新增第二份 repo 相对路径
invoke `bash scripts/test.sh --for-task gap-develop-red-priority-filer-cli-unresolvable-in-consumer-host --allow-thin`
control 修前拓扑（root 无 packages/）必须仍失败并落 cli-not-resolvable（⛔ 不伪造 filed）；只有 kernelPluginRoot 指向含 vendor bundle 的目录时才成功
resume 解析阶 / filing-failed 终止 / 载体写回 三处，任一落地即提交，其余留可续说明
```

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人 2026-12-15 选定本次立案范围（T1/T2/T3/T4，T5 并入 T1）；本条按 contract 立案，修法选「复用 resolveTaskCliEntry + 同段不重试」，⛔ 不把解析退回 PATH 猜测。

## AC

- [ ] AC1（红先行，消费方拓扑）：临时 root 无 `packages/`、`kernelPluginRoot` 指向含 `vendor/quay-native/dist/quay-native.js` 的目录 ⇒ `fileDevelopRedPriorityTask` 返回 ok，且 `tasks/gap-develop-baseline-fix-*.md` 真落盘（读文件；`filed_task_files` 计数 ≥1）。判据：`node --test plugin/test/develop-red-set.test.mjs` 该用例先红后绿，贴出 `ls` 命中行。
- [ ] AC2（负控：解析不出时如实且同段不重试）：同一 root 无 `packages/` 且无 kernelPluginRoot ⇒ 返回 reason 含固定 token `cli-not-resolvable` 与尝试过的路径；同一 `nonCleanSince` 段内再次求值得独立取值 `already-attempted`，不再 spawn（以临时 marker 文件未被创建为证）。判据：同文件用例 pass，贴出两次 reason 逐字。
- [ ] AC3（复用而非第二份路径）：`grep -c 'packages","quay-native","bin","quay-native.ts"' plugin/scripts/worker-fan-in.ts` 输出 = 0，且 `resolveTaskCliEntry` 在该文件被调用（grep 计数 ≥1，贴出前 3 条命中）。判据：两条命令的输出 = 0 与 ≥1。
- [ ] AC4（生产调用点接线）：`plugin/scripts/worker-driver.ts` 的 `applyDevelopRedObservation` 调用点把 `resolveKernelPluginRoot()` 的结果传进去（grep 贴出命中行），⛔ 不要求调用方手工传 CLI。判据：`grep -n "resolveKernelPluginRoot" plugin/scripts/worker-driver.ts` 命中 ≥1。
- [ ] AC5（回归）：`bash scripts/test.sh --for-task gap-develop-red-priority-filer-cli-unresolvable-in-consumer-host --allow-thin` rc=0，且 `plugin/test/develop-red-set.test.mjs` `# fail 0`。判据：贴出 rc 与 `# tests` / `# pass` / `# fail`。

## DoD

- 五条 AC 全绿，改动经 `scripts/test.sh` 泳道通过并合入 develop。
- **生产载体读数**：在一次真实机械 fan-in（root 无 `packages/` 的第三方工作区拓扑）或该工作区下一次红轮跨阈值时，`.quay/develop-red-set.json` 的 `action` 由 `filing-failed` 变 `filed`、`taskId` 非 null，`tasks/` 下确有该文件；**前/后两向读数都贴**。若该窗口内没有跨阈值红轮，写明「本窗口无跨阈值红轮，生产读数缺席」并贴出载体 `evaluatedAt` 与 `crossed` 逐字——⛔ 不编 0、不拿 fixture 当生产读数。
- ⛔ 不改 claudecodeui 或任何外部工作区的文件；⛔ 不新增 config 键除非同步 `init.ts` 的 LOOP_VERSION_DEFAULTS 与 init 模板（镜像两处）。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/routine-file-gate.ts
- plugin/scripts/driver-kernel-paths.ts
- plugin/test/develop-red-set.test.mjs
- tasks/gap-develop-red-priority-filer-cli-unresolvable-in-consumer-host.md