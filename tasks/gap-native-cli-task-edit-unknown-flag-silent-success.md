---
id: gap-native-cli-task-edit-unknown-flag-silent-success
title: native CLI task edit 静默吞未知 flag：exit 0 + "updated" 但一字未写（Core 同输入 exit 1）
status: ready
labels:
  - gap
  - defect
  - cli
parent: null
children: []
extra:
  schema: execution
---
## Finding

**native CLI 的 `task edit` 把未知 flag 静默吞掉并报成功。**

`packages/quay/src/cli/flags.ts:106-138` 的 `parseFlags()` 没有 allowlist、也不拒绝未知 flag——任何 `--foo bar` 都被接受并塞进 `flags`。Core 的 `task edit` 因此有一道地板：`packages/quay/src/cli/task-edit.ts:90-98`「一个 patch 字段都没有 ⇒ 打印 flag 清单 + exit 1」。**native 的 `task edit`（`packages/quay-native/bin/quay-native.ts:475-526`）没有这道地板**：patch 为空也照样 `store.write(id, {})` 并打印 `updated <id>`。

2026-12-14 实跑（`mktemp -d` + 手写 `tasks/T1.md`，正负控制同一次执行内）：

```
$ quay-native task edit T1 --statuz done      # 拼错的 flag
updated T1
exit=0
status: todo                                   # ← 什么都没写

$ quay-native task edit T1 --status done       # 正控制
updated T1
exit=0
status: done

$ quay task edit T1 --statuz done              # Core CLI，同一个 typo
quay task edit: at least one of --title/--status/--body/--body-file/--labels/--extra/--parent/--children/--depends-on/--goal-ac/--acceptance/--append-notes is required
exit=1
```

**同一份 typo，两个表面给出相反裁决**：Core 硬报错不写，native 报成功不写。这正是硬规则 3b 的镜像——「读不懂输入」必须有一个与「合格」可区分的取值，而 native 返回的是与成功同形的输出。

**同族的第二个实例（同一次实测）**：`--body-file` 在 native 的 `task edit` 里**根本没有分支**（`quay-native.ts:482-506` 只处理 `--body`），Core 的 `task-edit.ts:66` 支持它。⇒ `--body-file` 在 native 上是**静默 no-op**：exit 0 + "updated"，正文一字未动。（ADR 的 `write`/`new`/`edit` 路径有 `--body-file` 分支：`quay-native.ts:178` / `:238`，所以这是 task 路径漏了，不是全局没有。）

**成本形状**：静默 no-op 只有在回读时才发现；而回读恰恰是本项目正在修的另一条（`depends_on` 读面）。两者叠加时，「写了但没生效」与「没写」在 ABI 上同形。

## AC

- [ ] AC1（负控制，贴输出）：下面这条命令必须以非 0 退出，且**不打印 `updated`**、不修改文件：`QUAY_NATIVE_TASKS_DIR=<tmp>/tasks node --experimental-strip-types packages/quay-native/bin/quay-native.ts task edit T1 --statuz done`。输出须点名未知 flag（`--statuz`）。
- [ ] AC2（正控制）：同一次执行里 `--status done` 仍 exit 0 并真的写入；贴 `grep '^status:'` 两行对照。
- [ ] AC3 `--body-file` 二选一并钉死：实现它（读文件作正文），或**显式拒绝**（exit 1 + 说明）。⛔ 不得保持静默 no-op。
- [ ] AC4 机械守卫，不是逐 flag 手工表：未知 flag 的拒绝必须来自一份**每个 verb 的 flag 白名单**（或等价的 `parseFlags` 选项），并有一条测试断言「白名单外的 flag ⇒ 非 0」。贴 `grep` 证明白名单是数据驱动而非 if 链。
- [ ] AC5 回归：`bash scripts/test.sh --for-task gap-native-cli-task-edit-unknown-flag-silent-success` exit 0；并贴 `packages/quay/test/cli-edit-parity-conformance.test.mjs` 与 `packages/quay/test/cli-write-surface-parity.test.mjs` 的 pass 数。
- [ ] AC6 影响面：`parseFlags` 是**全 CLI 共用**的（`grep -rln "parseFlags" packages/quay/src/cli`），收紧要逐 verb 落地；贴出本轮实际收紧了哪些 verb、哪些留待后续（不得声称「全仓已收紧」而实际只改一个）。

## DoD

在一份真实的任务目录上，用同一条命令跑 before/after 两段输出：before = `updated T1` + exit 0 + `status:` 未变；after = 非 0 + 点名 `--statuz` + 文件字节未变（`sha256sum` 前后一致）。正控制（`--status`）同一轮贴出。fixture 单测只算必要不充分。

- [ ] AC1–AC6 全绿并贴读数。
- [ ] 未动 `task_write` 的 MCP 写面与 CAS 语义。
- [ ] 白名单覆盖到的 verb 清单如实列出，未覆盖的显式标为后续。

## Touches

- tasks/gap-native-cli-task-edit-unknown-flag-silent-success.md
- packages/quay/src/cli/flags.ts
- packages/quay-native/bin/quay-native.ts
- packages/quay/test/cli.test.mjs
- packages/quay/test/flags.test.mjs

## Dark Axis

该轴仍暗,理由:本改动只在 CLI 解析层拒绝未知输入，不新增模块间依赖、不改并发/资源/生产默认，L_D/L_G 图与改前相同，故无可采的数值读数。