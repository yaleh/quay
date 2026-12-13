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

- [ ] AC1 字面量归零（能取假）：`grep -nE "v4\.1flash|v4pro|deepseek|claude-fjdac" plugin/scripts/consumer-quay-deliverable-verify.sh` ⇒ 0 行（贴命令与输出）。
- [ ] AC2 缺省路径（能取假）：不传 `--model`、不设 `QUAY_VERIFY_MODEL` 时，实际 spawn 的 argv 不含 `--model`。用 stub launcher（把 `"$@"` 写入文件）实跑一次，贴 stub 收到的 argv。
- [ ] AC3 显式路径（能取假）：`--model X` 与 `QUAY_VERIFY_MODEL=X` 两种入口都让 stub 收到 `--model X`（贴两条 argv，证明不是「恒不传」）。
- [ ] AC4 负控制：`--help` 输出不含任何模型名/`claude-fjdac`；`bash -n plugin/scripts/consumer-quay-deliverable-verify.sh` exit 0。
- [ ] AC5 `bash plugin/scripts/capability-catalog.sh` 仍 exit 0（本任务不新增脚本，summary 计数不变）。

## DoD

REAL LANDING：用 stub launcher 在临时 consumer workspace 里实跑两条路径（缺省无 `--model` / 显式 `--model X`），argv 读数贴进 Evidence；脚本内模型名与 `claude-fjdac` 字面量 0 命中；改动经 task worktree 落到 develop。

- [ ] AC1-AC5 通过并贴读数
- [ ] 未引入新的 launcher/model 字面量
- [ ] landed develop（`git show develop:plugin/scripts/consumer-quay-deliverable-verify.sh` 可见改后内容）

## Touches

- plugin/scripts/consumer-quay-deliverable-verify.sh
- tasks/gap-consumer-quay-deliverable-verify-model-literal.md