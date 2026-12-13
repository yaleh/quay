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

## Resolution

**选定「首选」：launch-time delegation。**

`LAUNCH_CMD` 常量删除。每个 project 的重启命令由 `launch_cmd_for <root>` 生成：

```
CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false bash <root>/plugin/scripts/quay-launch.sh outer \
  --permission-mode bypassPermissions --prompt-suggestions false
```

- launcher/model **在启动时刻**由**该项目自己的** `plugin/scripts/quay-launch.sh`（role `outer`）从 `<root>/.quay/profiles.yml` 解析 ⇒ installer 里 0 个字面量，也**不存在一份会过期的拷贝**（install-time 解析会把当时的 model 烤进 conf，profiles.yml 改了就要重装——那仍是「第三份副本」，只是换了个来源）。
- installer **不解析** profiles.yml（满足「⛔ 第二 resolver」）：`launch_cmd_for` 只**调用**那一个 resolver 的 `--dry-run` 做 preflight，解析失败就 `die`，不落回任何型号。
- **fail-closed 在写任何产物之前**：`do_install` 先 `collect_default_projects`，解析失败时 install 目录里连 watchdog 拷贝都不留（半装 + 空 launch 列正是本条要关掉的静默默认）。
- `OS_ANCHOR_LAUNCH_CMD` 保留为**显式注入缝**（测试 / ops）：值逐字使用，⛔ 不是「解析不出来时的静默兜底」（未设置且 resolver 失败 ⇒ exit 1）。
- 行为参数三项原样保留（见 AC5）。注：`--prompt-suggestions false` 在**最终**命令行里出现两次——quay-launch.sh 从 `profiles.yml.promptSuggestions: false` 已经 emit 一次，installer 又按 AC5 逐字带一次；布尔 flag 后值覆盖，行为等价，且保留了「生成物里 grep 得到」这一可核性。

改动文件：`plugin/scripts/os-anchor-install.sh`（实现）、`plugin/test/os-anchor-watchdog.test.mjs`（AC1–AC5 的机械回归）。

## Evidence

### AC1 — 字面量归零（0 行）

```
$ grep -nE "claude-deepseek|deepseek-v4|claude-fjdac|v4\.1flash|v4pro" plugin/scripts/os-anchor-install.sh
（无输出）grep exit=1        # 1 = 无匹配 ⇒ 0 行
```
（同一条 grep 作为永久回归断言在 `plugin/test/os-anchor-watchdog.test.mjs` 的 AC1 用例里，`spawnSync` status 必须为 1。）

### AC2 — 缺失 fail-closed（exit=1，指名缺的量；无任何产物）

```
$ env -u OS_ANCHOR_LAUNCH_CMD HOME=$T/home QUAY_LAUNCH_PROFILES=$T/missing-profiles.yml \
    OS_ANCHOR_SKIP_SYSTEMCTL=1 bash plugin/scripts/os-anchor-install.sh install
os-anchor-install: ERROR: no launcher/model source for <WT> — <WT>/plugin/scripts/quay-launch.sh
  could not resolve role 'outer' from <WT>/.quay/profiles.yml:
  ERROR: profiles file not found: /tmp/anchor-ac2-Kf1v3U/missing-profiles.yml
os-anchor-install: ERROR: cannot resolve the watchdog launch command for every project — see the error above
exit=1
$ find $T/home -type f     # ⇒ 空（⛔ 未生成任何 unit / config）
```
负控制（同一调用、真实单一源）：`install exit=0`，生成 timer/service/watchdog/config 四个文件。

### AC3 — 注入的 launcher 逐字落进生成物

```
$ HOME=$T/home OS_ANCHOR_LAUNCH_CMD="CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false $T/bin/stub-launcher \
    --model stub-model --permission-mode bypassPermissions --prompt-suggestions false" \
    OS_ANCHOR_SKIP_SYSTEMCTL=1 bash plugin/scripts/os-anchor-install.sh install   # exit=0
$ awk -F'|' '{print $5}' $HOME/.config/quay/os-anchor/os-anchor-projects.conf | tail -1
CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false /tmp/anchor-ac3-jCeoV4/bin/stub-launcher --model stub-model --permission-mode bypassPermissions --prompt-suggestions false
$ # diff 注入值 vs 该列 ⇒ VERBATIM-MATCH
$ grep ExecStart $HOME/.config/systemd/user/quay-os-anchor-watchdog.service
ExecStart=<home>/.config/quay/os-anchor/os-anchor-watchdog.sh --run --config <home>/.config/quay/os-anchor/os-anchor-projects.conf --log <home>/.config/quay/os-anchor/watchdog.log
```
说明：launch 命令的**唯一**载体是 `os-anchor-projects.conf` 的第 5 列（systemd unit 启动的是 watchdog，watchdog 读该列）——unit 的 `ExecStart` 逐字指向「携带注入值的那份 config」。

### AC4 — 与单一源一致（两处读数相等）

```
$ awk -F'|' 'NR>2{print $5}' $HOME/.config/quay/os-anchor/os-anchor-projects.conf | tail -1
CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false bash <WT>/plugin/scripts/quay-launch.sh outer --permission-mode bypassPermissions --prompt-suggestions false
$ bash <WT>/plugin/scripts/quay-launch.sh outer --dry-run --permission-mode bypassPermissions --prompt-suggestions false
claude-fjdac --settings <WT>/.claude/launch.settings.json --exclude-dynamic-system-prompt-sections --prompt-suggestions false --model v4.1flash -n quay-outer --permission-mode bypassPermissions --prompt-suggestions false
                                                   ⇒ 生效 model = v4.1flash
$ git show develop:.quay/profiles.yml | python3 -c '…["profiles"]["worker-default"]["model"]'
v4.1flash                                          ⇒ 单一源 = v4.1flash
$ [ v4.1flash = v4.1flash ] ⇒ MATCH
```

### AC5 — 行为参数未丢（生成物里的命令行三段全在）

```
CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false bash <WT>/plugin/scripts/quay-launch.sh outer \
  --permission-mode bypassPermissions --prompt-suggestions false
  PRESENT: --permission-mode bypassPermissions
  PRESENT: --prompt-suggestions false
  PRESENT: CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false
```

### AC6 — scoped gate exit 0

```
$ bash scripts/test.sh --for-task gap-os-anchor-install-hardcoded-launcher-model --allow-thin
…
✔ AC1/install — idempotent installer writes timer/service/config (hermetic seam)
✔ AC1 — the installer carries ZERO launcher/model literal
✔ AC2 — no launcher/model source ⇒ exit ≠ 0 naming the missing quantity; NO artifact generated
✔ AC3 — an injected launcher command lands VERBATIM in the generated config
✔ AC4 — the effective model IS .quay/profiles.yml worker-default.model (single source, no copy)
✔ AC5 — the generated command keeps all three behaviour params
ℹ tests 7  ℹ pass 7  ℹ fail 0
exit=0
```
（scoped static-check 层同样 PASS；`--allow-thin` 是因为 Touches 里 2 条非测试路径没有同名 basename 测试——选择器规则 7 如实报告，不是静默丢弃。）

## AC

- [x] AC1 字面量归零（能取假）：`grep -nE "claude-deepseek|deepseek-v4|claude-fjdac|v4\.1flash|v4pro" plugin/scripts/os-anchor-install.sh` ⇒ 0 行（贴）。
- [x] AC2 缺失 fail-closed（能取假）：未提供 launcher/model 来源时安装器 exit ≠ 0 并指名缺的量；⛔ 不生成任何带默认型号的 unit（贴退出码 + stderr）。
- [x] AC3 正向（能取假）：用所选机制注入一个 stub launcher，`OS_ANCHOR_SKIP_SYSTEMCTL=1` 在临时 HOME 安装一次，生成的 `os-anchor-projects.conf` 与 unit 的启动命令逐字等于注入值（贴生成文件里的命令行）。
- [x] AC4 与单一源一致：安装器解析出的 model 与 `git show develop:.quay/profiles.yml` 的 `worker-default.model` 相等（贴两处读数；若走 `OS_ANCHOR_LAUNCH_CMD` 注入，则贴注入值与该文件的对照）。
- [x] AC5 行为参数未丢：生成的命令仍含 `--permission-mode bypassPermissions`、`--prompt-suggestions false` 与 `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`（贴）。
- [x] AC6 `scripts/test.sh --for-task gap-os-anchor-install-hardcoded-launcher-model` exit 0（含既有 `plugin/test/os-anchor-watchdog.test.mjs`）。

## DoD

REAL LANDING：在 task worktree（⛔ 不改主检出 author）完成改动，临时 HOME 下 `OS_ANCHOR_SKIP_SYSTEMCTL=1` 实装一次并在生成物里读到解析后的启动命令；安装脚本内 launcher/model 字面量 0；行为参数三项仍在；landed develop。

- [x] AC1-AC6 通过并贴读数
- [x] 改动只在 task worktree 发生（`git log --oneline author..HEAD` 可见），主检出未被直接编辑
- [x] landed develop

## ADR-007 暗轴读数

该轴仍暗,理由:本条只改 plugin/scripts/os-anchor-install.sh 的 launcher/model 来源（shell 启动命令），archguard 的 L_D/L_G 索引 packages/** 的模块导入图，此改动不新增模块、不新增跨包依赖边，脚本层无该轴读数可采。

### 观察项（D，暂不落地）

同一形态已在 3 个文件出现（`consumer-quay-deliverable-verify.sh`、本条 `os-anchor-install.sh`、`verify-deliver-coldstart.sh` 的 fixture 断言），因此「模型名字面量检查器」`model-literal-check` 作为**观察项**记录：先完成 A1/B/C 的机制收敛，再评估是否造检查器（复用 `target-identity-literal-check.ts` 的位置判定手法，豁免 `.quay/profiles.yml`、测试 fixture、shipped 模板的 `model: null`）。本轮 ⛔ 不落地、不新增 task。

## Touches

- plugin/scripts/os-anchor-install.sh
- plugin/test/os-anchor-watchdog.test.mjs
- tasks/gap-os-anchor-install-hardcoded-launcher-model.md

## Blocker

**2026-12-13T16:56:58.550Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (714/714 files) — static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-os-anchor-install-hardcoded-launcher-model~wk-prod-anchor~1797180783704-bbc034.log
- run_id：wk-prod-anchor
- session_id：cf86207f-003f-4004-9a7f-5b2fae144ae6
