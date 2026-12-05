---
id: gap-ac331-stale-plugin-link-criterion-reanchor
title: AC-331 判据的 .quay/plugin 符号链接子句已被 2026-10-25 人裁定反转：把判据重新锚定到 retire
  语义（全新安装后该路径必须不存在），并用实跑读数让 AC 重新为真
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-331
---
## Finding

2026-12-05 本轮的 AC-331 复验直接跑了判据原文（不是读旧账尾），失败点只有一个：`test -L "$T/.quay/plugin"` ⇒ `CAUSE=plugin-link-missing`。同一次运行的其余所有断言都通过（`.quay/config.yml`、`.quay/profiles.yml`、`.claude/launch.settings.json`、`.claude/settings.json`（含 `enabledPlugins`）、`.gitignore`、`tasks/`、`goals/`、`test_command` 检测、`repo_root`、`quay config validate`，且 `quay init --root <dir> --project p` 退出 0）。init 自己在 stdout 里写明：`project-plugin-link: absent — no .quay/plugin entry (init no longer creates it)`。

根因不是实现退化，而是判据过期。2026-10-25 人裁定（任务 `gap-quay-init-retire-project-plugin-link`，done）反转了这条保证：`quay init` **不再创建** `<ws>/.quay/plugin`，只删除遗留的符号链接（`retireProjectPluginLink`，`packages/quay/src/init/provider-maintenance.ts:215`；该函数没有 create 分支，那项任务的 DoD 明写「不保留创建链接分支的任何可达路径」）。AC-331 在 2026-10-07 的修复（任务 `gap-init-cli-lays-full-closed-set-and-detects-project-values-without-the-shell-script`，done）当时把「刷新 `.quay/plugin` 链接」写进判据是符合当时意图的；2026-10-25 的裁定之后，同一个子句变成断言一个仓库**故意不做**的行为，于是账尾每一轮都只能读到 fail。

因此本任务**不是**把链接造回来——那等于推翻 2026-10-25 的人裁定。要恢复的是判据与仓库现行意图的一致性：把链接子句改写为断言现行保证（全新安装后该路径必须不存在；遗留符号链接会被 retire），其余每个子句**逐字保留**，理由写进 AC 记录自身。

<!-- dedup-ref --> 去重：`grep -rln 'AC-331' tasks/` 只命中 4 个 done 任务（AC-329/330/332/333 的兄弟任务 + 上述 2026-10-07 完成的任务），无 todo/ready/needs-human 任务声称 AC-331；本任务不与它们合并（它们已落地，且本任务的操作对象是 AC 记录本身，不是 init 代码）。

逐字消费者预检（2026-12-05 立案时实测）：`grep -rln 'goals/AC-331\|AC-331-' packages/*/test plugin/test` 命中 0；13 处 `AC-331` 命中全是注释提及，没有任何测试逐字提取这条 criterion 去跑（`goal-criterion-text-is-a-full-shell-command` 那类载体不在这里）。所以改判据本身不会让 develop 套件变红。

## AC

- [ ] AC1（判据等强度重锚）：`node packages/quay/bin/quay.js goal show AC-331 --json | jq -r .criterion` 的新文本保留原判据的**每一个**子句（闭集 5 文件 + `tasks/`/`goals/` 目录 + `.gitignore` 覆盖 `.quay` + `enabledPlugins` + `test_command` + `repo_root` + `quay config validate` + init 退出 0），仅把 `test -L "$T/.quay/plugin"` 子句替换为断言「全新安装后 `.quay/plugin` 不存在且不是符号链接」，并在 criterion 内以注释点名 2026-10-25 人裁定；贴改前/改后完整 criterion 与逐子句核对表。
- [ ] AC2（expect 与判据一致）：`goal show AC-331 --json | jq -r .expect` 不再说「刷新 .quay/plugin 链接」，而是说「不创建 .quay/plugin（遗留符号链接会被删除）」；贴改前/改后全文。
- [ ] AC3（理由落在 AC 记录自身，可审计）：AC 记录的 `origin` 追加一段重锚理由（引用 2026-10-25 人裁定与任务 `gap-quay-init-retire-project-plugin-link`），且 `goal show AC-331 --json | jq -r .origin` 能看到该文本；⛔ 不得只写在任务体里。
- [ ] AC4（改后判据实跑为真）：把改后的 criterion 全文落到临时脚本，在一个只有 `package.json` 的空 git 仓库（`mktemp -d`）上从仓库根跑一次，退出 0；贴完整输出与 `echo $?`。
- [ ] AC5（账尾翻绿）：`node packages/quay/bin/quay.js goal gate AC-331 --json` 在新判据上跑一次，随后 `goal show AC-331 --json | jq -r .evidence.verdict` 为 `pass` 且时间戳晚于本次改判据时刻；贴 gate 输出与 evidence 读数。
- [ ] AC6（负控制，证明新子句能取假）：在 AC4 的临时仓库里手工 `ln -s /tmp "$T/.quay/plugin"` 后单独重跑新链接子句，必须**失败**而非通过；贴该失败输出。若符号链接存在时子句仍通过，说明新判据是空转的（硬规则 4c）。
- [ ] AC7（兜底路径必须显式）：若 `quay goal write AC-331 --criterion …` 对 achieved AC 被机制拒绝（贴拒绝输出），则改为 `--status superseded` 并在 `--origin` 写明「AC-331 的整体保证仍是我方意图且为真，唯有 plugin-link 子句被 2026-10-25 人裁定反转；因记录不可改判据而整条 supersede 并引用本任务」，贴 `goal show` 最终 status。⛔ 不得静默二选一：必须贴实际走的是哪条路径。
- [ ] AC8（改判据后的消费者复核）：重跑 `grep -rln 'goals/AC-331\|AC-331-' packages/*/test plugin/test` 并贴命中（立案实测 0）；若执行时非 0，逐条跑这些测试文件，贴改前/改后读数，出现新红就修或改判据而不是放着。

## DoD

真实落地：AC 记录本身被改（`goals/` 下的 AC-331 记录经 `quay goal write` 写入，不是只改任务体），改后的判据在一个全新临时仓库上实跑为真并被 `quay goal gate` 记入账尾（`evidence.verdict=pass`，时间戳晚于改判据时刻）。改判据必须是**等强度重锚**：原判据每个子句都在（逐条列出核对），被替换的子句从「链接必须存在」变成「链接必须不存在」，不是删掉检查；⛔ 任何子句被删除或弱化（例如去掉 `quay config validate`）都算未完成。理由必须写在 AC 记录自己的 `origin` 里，任何只读 goal 记录的人都能审计。⛔ 不得修改 `packages/quay/src/init/**` 把链接造回来——那是推翻 2026-10-25 人裁定。

## Touches

- `goals/AC-331-cli-单独就能完成全新安装的完整闭集写入与检测-无需-quay-init-sh.md`
- `tasks/gap-ac331-stale-plugin-link-criterion-reanchor.md`
