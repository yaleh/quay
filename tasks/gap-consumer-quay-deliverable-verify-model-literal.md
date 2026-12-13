---
id: gap-consumer-quay-deliverable-verify-model-literal
title: consumer-quay-deliverable-verify.sh 写死 launcher/model：去字面量，MODEL 缺省为空时不追加
  --model
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Finding

`plugin/scripts/consumer-quay-deliverable-verify.sh` 把宿主相关的 launcher/model 写死在四处（:6 头注释、:10 usage、:23 `MODEL="${QUAY_VERIFY_MODEL:-v4pro-anthropic}"`、:30 help），launcher 同样在 :22 固定为 `claude-fjdac`。这两个值本来已经由 `.quay/profiles.yml` 的 `worker-default`（launcher/model）与 `~/.local/bin/claude-fjdac`（网关 env + 三个 DEFAULT_*_MODEL）承载——脚本是第三份副本。

漂移已发生（实测）：2026-12-14 worker-default 的 model 从 `v4pro-anthropic` 改为 `v4.1flash`（提交 e5917e918），而脚本仍默认 `v4pro-anthropic`；它自己的头注释却写着「= 本仓库 worker profile 的 launcher/model」。于是这支「验证交付面」的 drill 实际跑在另一套模型上，且没有任何检查器会因此报红（与「合格」同形，硬规则 3b）。

脚本要验的是 MCP server 连得上、skills 可调用（见 :1-12 的 ①-④），与具体模型无关；launcher 自身已导出默认模型。

### 改法（A1）

1. `LAUNCHER` 只从 `--launcher` / `QUAY_VERIFY_LAUNCHER` 取：缺省 `claude`（可移植），⛔ 不再把 `claude-fjdac` 写进仓库代码；注释说明「本机请传 claude-fjdac」。
2. `MODEL` 只从 `--model` / `QUAY_VERIFY_MODEL` 取，缺省为空；为空时 ⛔ 不追加 `--model`（让 launcher 决定），非空时才追加。
3. 用 bash 数组拼 argv（`ARGS=(-p --permission-mode bypassPermissions); [ -n "$MODEL" ] && ARGS+=(--model "$MODEL")`），两处调用点（:51/:61）共用。
4. 头注释 / usage / help 全部去掉模型名与 host-specific launcher 字面量。

## AC

- [x] AC1 字面量归零（能取假）：`grep -nE "v4\.1flash|v4pro|deepseek|claude-fjdac" plugin/scripts/consumer-quay-deliverable-verify.sh` ⇒ 0 行（贴命令与输出）。
- [x] AC2 缺省路径（能取假）：不传 `--model`、不设 `QUAY_VERIFY_MODEL` 时，实际 spawn 的 argv 不含 `--model`。用 stub launcher（把 `"$@"` 写入文件）实跑一次，贴 stub 收到的 argv。
- [x] AC3 显式路径（能取假）：`--model X` 与 `QUAY_VERIFY_MODEL=X` 两种入口都让 stub 收到 `--model X`（贴两条 argv，证明不是「恒不传」）。
- [x] AC4 负控制：`--help` 输出不含任何模型名/`claude-fjdac`；`bash -n plugin/scripts/consumer-quay-deliverable-verify.sh` exit 0。
- [x] AC5 `bash plugin/scripts/capability-catalog.sh` 仍 exit 0（本任务不新增脚本，summary 计数不变）。

## DoD

REAL LANDING：用 stub launcher 在临时 consumer workspace 里实跑两条路径（缺省无 `--model` / 显式 `--model X`），argv 读数贴进 Evidence；脚本内模型名与 `claude-fjdac` 字面量 0 命中；改动经 task worktree 落到 develop。

- [x] AC1-AC5 通过并贴读数
- [x] 未引入新的 launcher/model 字面量
- [ ] landed develop（`git show develop:plugin/scripts/consumer-quay-deliverable-verify.sh` 可见改后内容）（待外部）

## Evidence

执行面：task worktree `/home/yale/work/quay-worktrees/gap-consumer-quay-deliverable-verify-model-literal`，分支 `task/gap-consumer-quay-deliverable-verify-model-literal`。

- AC1：`grep -nE "v4\.1flash|v4pro|deepseek|claude-fjdac" plugin/scripts/consumer-quay-deliverable-verify.sh` ⇒ 0 行（exit 1，无输出）。正控制：同一谓词对改前版本 `git show develop:plugin/scripts/consumer-quay-deliverable-verify.sh | grep -nE "v4\.1flash|v4pro|deepseek|claude-fjdac"` ⇒ 6 行（:6 / :10 / :14 / :22 / :23 / :30），证明谓词能命中真样本。
- AC2：stub launcher（把 `"$@"` 逐行写进 `$ARGV_FILE`）+ 临时 consumer workspace（`.quay/config.yml`）实跑，缺省（不传 `--model`、`env -u QUAY_VERIFY_MODEL`）时 stub 收到的 argv（两处调用点各一次）：
  ```
  INVOKE
  <-p>
  <--permission-mode>
  <bypassPermissions>
  <使用 quay MCP 的 task_list 工具（不带参数）列出任务，只报告任务总数和前 2 条 id。不要修改任何文件。>
  INVOKE
  <-p>
  <--permission-mode>
  <bypassPermissions>
  </quay-task-operator 读取当前项目任务，不要做任何修改>
  ```
  两处调用点均无 `--model`；drill 读数 `RESULT: pass=5 fail=0`。
- AC3：显式入口两条。①`--model X` ②`QUAY_VERIFY_MODEL=X`，stub 各收到：
  ```
  <-p> <--permission-mode> <bypassPermissions> <--model> <X> <prompt…>   （① 与 ② 两处调用点均如此，两条路径逐字相同）
  ```
  两条 drill 均 `RESULT: pass=5 fail=0` ⇒ 不是「恒不传」。
- AC4：`bash plugin/scripts/consumer-quay-deliverable-verify.sh --help` exit 0，输出 `用法: bash … --root <project> [--launcher <cmd>] [--model <id>]（缺省 launcher=claude，model 为空 ⇒ 不传 --model）`，不含任何模型名 / 宿主 launcher 字面量；`bash -n plugin/scripts/consumer-quay-deliverable-verify.sh` exit 0（SYNTAX_OK）。
- AC5：`bash plugin/scripts/capability-catalog.sh` exit 0；`summary: 462 scripts | 462 declared | 0 unclassified | 455 ship`，与改前（develop 检出同命令）逐字一致。
- 该轴仍暗,理由:本任务只改一支 dev-tree 验证 drill 的 launcher/model argv 拼装（bash 数组 + 两处共用），不新增模块、不新增 import 边，L_D/L_G 无可测增量。

## Touches

- plugin/scripts/consumer-quay-deliverable-verify.sh
- tasks/gap-consumer-quay-deliverable-verify-model-literal.md
