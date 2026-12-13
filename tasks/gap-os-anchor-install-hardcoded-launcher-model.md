---
id: gap-os-anchor-install-hardcoded-launcher-model
title: os-anchor-install.sh 的 LAUNCH_CMD 写死 claude-deepseek --model
  deepseek-v4-flash（本机网关已无该模型）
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

`plugin/scripts/os-anchor-install.sh:62` 的 `LAUNCH_CMD` 是 OS 级 watchdog 重启会话时逐字使用的命令：

`LAUNCH_CMD="CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false claude-deepseek --model deepseek-v4-flash --permission-mode bypassPermissions --prompt-suggestions false"`

三个问题：

1. **与本机网关不一致（实测）**：本机网关 `http://127.0.0.1:26510/` 的 `/v1/models` 导出 `v4.1flash / v4.1flash-anthropic / v4pro / v4pro-anthropic / gpt-* / glm-* / …`，**没有任何 `deepseek-*` 名称**；`claude-deepseek` 也不在本机可用 launcher 之列（本机是 `claude-fjdac`）。⇒ watchdog 一旦真的重启会话，请求的是网关不认识的模型（`.quay/profiles.yml` 的 2026-09-23 记录已实测过同一失败形态：400 "Invalid model name" ⇒ worker 连续快速死亡）。
2. **第三份副本**：launcher/model 的单一载体是 `.quay/profiles.yml` 的 `worker-default`（当前 `claude-fjdac` / `v4.1flash`），installer 又写了一份。
3. **安装路径代码**：本条改动落在安装器（生成 systemd user unit + projects.conf），⛔ 不在主检出 `author` 上直接改——必须进 task worktree，走正常 AC/DoD 与 fan-in。

注：本任务只解决「取值硬编码」；`--permission-mode bypassPermissions` / `--prompt-suggestions false` / `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false` 这些**行为参数**由 `gap-os-anchor-watchdog-launch-missing-prompt-suggestions` 确立，本次必须原样保留。

### 改法方向（执行者选定并在 Evidence 说明）

- 首选：`LAUNCH_CMD` 改为调用 `quay-launch.sh <role> -p <prompt>`（该入口已经从 `.quay/profiles.yml` 解析 launcher/model），行为参数作为 argv 传给 claude。
- 或：保留命令串但去掉宿主默认值——`OS_ANCHOR_LAUNCH_CMD` / `--launch-cmd` 必填，缺失 fail-closed（exit ≠ 0，指名缺哪个量），⛔ 不静默落回某个型号。
- ⛔ 不要在 installer 里再实现一份 profiles.yml 解析（第二 resolver）。

## AC

- [ ] AC1 字面量归零（能取假）：`grep -nE "claude-deepseek|deepseek-v4|claude-fjdac|v4\.1flash|v4pro" plugin/scripts/os-anchor-install.sh` ⇒ 0 行（贴）。
- [ ] AC2 缺失 fail-closed（能取假）：未提供 launcher/model 来源时安装器 exit ≠ 0 并指名缺的量；⛔ 不生成任何带默认型号的 unit（贴退出码 + stderr）。
- [ ] AC3 正向（能取假）：用所选机制注入一个 stub launcher，`OS_ANCHOR_SKIP_SYSTEMCTL=1` 在临时 HOME 安装一次，生成的 `os-anchor-projects.conf` 与 unit 的启动命令逐字等于注入值（贴生成文件里的命令行）。
- [ ] AC4 与单一源一致：安装器解析出的 model 与 `git show develop:.quay/profiles.yml` 的 `worker-default.model` 相等（贴两处读数；若走 `OS_ANCHOR_LAUNCH_CMD` 注入，则贴注入值与该文件的对照）。
- [ ] AC5 行为参数未丢：生成的命令仍含 `--permission-mode bypassPermissions`、`--prompt-suggestions false` 与 `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`（贴）。
- [ ] AC6 `scripts/test.sh --for-task gap-os-anchor-install-hardcoded-launcher-model` exit 0（含既有 `plugin/test/os-anchor-watchdog.test.mjs`）。

## DoD

REAL LANDING：在 task worktree（⛔ 不改主检出 author）完成改动，临时 HOME 下 `OS_ANCHOR_SKIP_SYSTEMCTL=1` 实装一次并在生成物里读到解析后的启动命令；安装脚本内 launcher/model 字面量 0；行为参数三项仍在；landed develop。

- [ ] AC1-AC6 通过并贴读数
- [ ] 改动只在 task worktree 发生（`git log --oneline author..HEAD` 可见），主检出未被直接编辑
- [ ] landed develop

### 观察项（D，暂不落地）

同一形态已在 3 个文件出现（`consumer-quay-deliverable-verify.sh`、本条 `os-anchor-install.sh`、`verify-deliver-coldstart.sh` 的 fixture 断言），因此「模型名字面量检查器」`model-literal-check` 作为**观察项**记录：先完成 A1/B/C 的机制收敛，再评估是否造检查器（复用 `target-identity-literal-check.ts` 的位置判定手法，豁免 `.quay/profiles.yml`、测试 fixture、shipped 模板的 `model: null`）。本轮 ⛔ 不落地、不新增 task。

## Touches

- plugin/scripts/os-anchor-install.sh
- tasks/gap-os-anchor-install-hardcoded-launcher-model.md

## Blocker

**2026-12-13T16:56:58.550Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (714/714 files) — static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-os-anchor-install-hardcoded-launcher-model~wk-prod-anchor~1797180783704-bbc034.log
- run_id：wk-prod-anchor
- session_id：cf86207f-003f-4004-9a7f-5b2fae144ae6
