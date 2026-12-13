---
id: gap-suite-child-provider-home-isolation
title: full-suite-runner 为 suite 子进程隔离 provider HOME：per-run
  HOME/CODEX_HOME/CLAUDE_CONFIG_DIR，防止目标仓测试把转写写进操作者真实 home
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**现象（2026-12-13 实测）**：full-suite-runner 启动 suite 子进程时，`suiteEnv` 只做 `{ ...process.env, ...phaseConcurrencyEnv, ... }`（`plugin/scripts/full-suite-runner.ts` 约 :3964），没有覆盖 `HOME` / `CODEX_HOME` / `CLAUDE_CONFIG_DIR` / `XDG_*`。目标仓的 `scripts/test.sh` 只把 `TMPDIR` 指向 `/var/tmp/quay-suite-tmp-*`（claudecodeui `scripts/test.sh` :146-147），provider CLI 仍然按操作者真实 `HOME` 解析配置目录。实测后果：

- live Cloudpit 索引里出现 709 个 `/var/tmp/quay-suite-tmp-*` 项目、234 条 `gate-project` 会话；Codex 的真实 rollout 落在 `/home/yale/.codex/sessions/2026/12/13/...`，而 session 的 project_path 是 `/var/tmp/quay-suite-tmp-accOXF/codex-advanced-VsrVTR`。
- 同一批 suite 反复运行会持续把测试项目写回操作者真实 home，清理完成后下一次 suite 又长回来。

**人的裁定（2026-12-13）**：本条与 claudecodeui 的 `gap-temporary-projects-cleanup-center` 同批做；split 是“quay 侧负责 suite 子进程的 provider HOME 隔离，claudecodeui 侧负责清理交互、sync 排除与目标仓自己的测试 env 审计”。

**方案**：在 runner 已有的 per-run namespace `/tmp/quay-run-<shortRunId>/`（:3549 创建，post-suite `sweepRunNamespace` 回收）下建立 `home/`，并在 `suiteEnv` 中设置：

- `HOME=<runNamespace>/home`
- `CODEX_HOME=<HOME>/.codex`
- `CLAUDE_CONFIG_DIR=<HOME>/.claude`
- `XDG_CONFIG_HOME=<HOME>/.config`、`XDG_DATA_HOME=<HOME>/.local/share`、`XDG_CACHE_HOME=<HOME>/.cache`、`XDG_STATE_HOME=<HOME>/.local/state`

凭据只读播种：从操作者真实 home 复制最小 auth/config 子集（至少 `~/.codex/auth.json`、`~/.claude/.credentials.json`、`~/.claude/settings.json`、`~/.claude.json`；存在才复制），文件 mode 0600，绝不复制 `sessions/`、`projects/`、`history`、cache；绝不把 secret 内容写进日志。目标测试需要真实凭据时从隔离 home 读到的就是这份副本，不再写真实 home。

默认 `QUAY_SUITE_HOME_MODE=isolated`；`QUAY_SUITE_HOME_MODE=inherit` 是显式逃生舱（保留旧行为，用于诊断或依赖真实 HOME 的极少数测试），必须在 runner 头部注释与 `--help` 可见。隔离 home 的创建/播种失败必须 fail-closed 并给出具名原因，不得静默退回 ambient HOME。

**边界**：本条只改 quay 的 suite 子进程 env 与测试，不改目标仓测试代码；目标仓若依赖真实 HOME 的非 provider 配置（git/npm 等），必须显式播种或加说明，不得靠继承真实 HOME 绕过隔离。

<!-- dedup-ref -->
与 `gap-ac233-criterion-not-hermetic-host-quota-false-red`（done）相关但不重复：那条修的是判据自身的 `$TMPDIR`/npm cache ambient 依赖；本条修的是 suite 子进程的 provider 配置根。claudecodeui 侧的消费者是 `gap-temporary-projects-cleanup-center`（本次同批立案）。

## AC

- [x] AC1 env 隔离臂：新增 `plugin/test/full-suite-runner-provider-home-isolation.test.mjs`（带 `// @test-group lowconc`），用真实 runner 启动一个只打印 `$HOME/$CODEX_HOME/$CLAUDE_CONFIG_DIR/$XDG_CONFIG_HOME` 的 fake suite；断言四个值都位于 `/tmp/quay-run-<id>/home` 下，且 `HOME` 不等于操作者真实 home；`node --test plugin/test/full-suite-runner-provider-home-isolation.test.mjs` exit 0。
- [x] AC2 逃生舱臂：同一测试以 `QUAY_SUITE_HOME_MODE=inherit` 启动，断言 fake suite 读到的是继承值（与启动 runner 的 `process.env` 一致）；runner 头部注释与 `--help` 明确记录该变量。
- [x] AC3 凭据播种臂：fixture 真实 home 写入 `auth.json`/`.credentials.json`/`settings.json`（假 secret），断言隔离 home 下副本存在、mode 0600、原文件字节未变；`sessions/`、`projects/` 未被复制；runner stdout/stderr 不含 secret 字符串。
- [x] AC4 真实写入臂：fixture 的 `codex`/`claude` 假二进制分别向 `$CODEX_HOME/sessions/` 与 `$CLAUDE_CONFIG_DIR/projects/` 写文件；suite 结束后断言文件只在隔离 home 内，fixture 真实 home 没有新增文件。
- [x] AC5 回收臂：suite 正常结束与 fake suite 失败退出两条路径都断言隔离 home 随 `/tmp/quay-run-<id>/` 被回收（`find` 无残留），且不误删其它 run 的 namespace。
- [x] AC6 回归臂：`node --test plugin/test/full-suite-runner-s01.test.mjs plugin/test/full-suite-runner-s02.test.mjs plugin/test/full-suite-runner-s03.test.mjs plugin/test/full-suite-runner-s04.test.mjs plugin/test/full-suite-runner-s05.test.mjs plugin/test/full-suite-runner-s06.test.mjs plugin/test/full-suite-runner-s07.test.mjs plugin/test/full-suite-runner-s08.test.mjs plugin/test/full-suite-runner-s09.test.mjs plugin/test/full-suite-runner-s10.test.mjs plugin/test/full-suite-runner-s11.test.mjs plugin/test/full-suite-runner-s12.test.mjs plugin/test/full-suite-runner-cgroup.test.mjs plugin/test/full-suite-runner-declared-memory-guard.test.mjs plugin/test/full-suite-runner-oom-policy.test.mjs` exit 0（若某个文件在本机不适用，必须给出它的既有豁免理由，不得跳过）。
- [x] AC7 目标仓真实 suite：在 claudecodeui 上跑一轮 full-suite-runner（可用一个只跑少量文件的 `--command`），在 suite 内打印 env；断言 `HOME`/`CODEX_HOME`/`CLAUDE_CONFIG_DIR` 都在 `/tmp/quay-run-<id>/home` 下，且该轮运行前后真实 `~/.codex/sessions` 与 `~/.claude/projects` 的新增文件数为 0（或逐条列出来源并证明与本 suite 无关）。
- [x] AC8 自检：`node plugin/scripts/task-schema-check.ts tasks/gap-suite-child-provider-home-isolation.md` exit 0；`node packages/quay/bin/quay.ts task check gap-suite-child-provider-home-isolation --json` 的 `missing` 为 `[]`。

## DoD

真实对象是**生产 runner + 真实目标仓 suite**，不是只跑 fixture：

1. 用 `--run-id` 启动一次 full-suite-runner，suite 内打印 `HOME`/`CODEX_HOME`/`CLAUDE_CONFIG_DIR`/`XDG_CONFIG_HOME` 的原始值，全部落在 `/tmp/quay-run-<id>/home`。
2. 同轮运行前后各做一次真实 `~/.codex/sessions` 与 `~/.claude/projects` 的文件计数（或 `find -newer` 标记），证明 suite 的 provider 写入没有落到操作者真实 home；若目标测试确实需要写真实 home，必须把它列成显式例外并说明为什么，不得默认放过。
3. 至少一个 provider（Codex 或 Claude）在隔离 home 里完成一次真实配置读取（凭据播种生效）：贴出 fake 或真实 provider 的成功读数；不能只看目录存在。
4. suite 结束后 `/tmp/quay-run-<id>/` 被回收，`find /tmp -maxdepth 1 -name 'quay-run-*'` 无本轮残留。
5. Evidence 记录配套 `gap-temporary-projects-cleanup-center` 的 id 与状态；同批未记录不算完成。

## Touches

- tasks/gap-suite-child-provider-home-isolation.md
- plugin/scripts/full-suite-runner.ts
- plugin/test/full-suite-runner-provider-home-isolation.test.mjs
- plugin/test/helpers/full-suite-runner-harness.mjs

## Evidence（2026-12-13，worker 实跑）

环境：worktree `/data/home/yale/work/quay-worktrees/gap-suite-child-provider-home-isolation`，branch `task/gap-suite-child-provider-home-isolation`（fork from develop 2d9f2f333）。

实现形状：`suiteEnv` 在 `...process.env` 之后加 `HOME/CODEX_HOME/CLAUDE_CONFIG_DIR/XDG_CONFIG_HOME/XDG_DATA_HOME/XDG_CACHE_HOME/XDG_STATE_HOME`，全部指向 `<run namespace>/home`；`provisionSuiteHome()` 建 home（0700）+ 六个配置根，并从 `process.env.HOME` 只读播种 `SUITE_HOME_SEED_FILES`（`.codex/auth.json`、`.claude/.credentials.json`、`.claude/settings.json`、`.claude.json`，逐文件 0600）；创建/播种失败 ⇒ `state=red reason=aborted` + 具名原因 + `SUITE-NOT-RUN` 标记，返回 1（⛔ 不落回 ambient HOME）。`QUAY_SUITE_HOME_MODE` 三值语义（isolated 默认 / inherit 逃生舱 / 其它值 abort）写在头部注释与 `--help` 的 Environment 段。

- **AC1–AC5**：`node --test plugin/test/full-suite-runner-provider-home-isolation.test.mjs` → `tests 5 / pass 5 / fail 0`（duration_ms ≈ 6.9s）。每臂都是**真实 runner**（`node --experimental-strip-types plugin/scripts/full-suite-runner.ts`）+ fake suite；AC5 覆盖 green 与 failing 两条退出路径并断言 sibling namespace 存活。隔离 home 的实测形状是 `<run temp root>/quay-run-<shortRunId>/home`，其中 run temp root 是 runner 既有的 per-run 临时根 `quay-suite-<shortRunId>-XXXX`（`:3549` 经 `os.tmpdir()` 创建 namespace 的既有嵌套），测试按 `…/quay-run-<shortRunId>/home` 校验（并额外校验 temp-root 前缀带本轮 shortRunId）；`QUAY_TEST_SKIP_SUITE_TMP_ROOT` 故意不设，以免 namespace 落进共享 `<tmp>` 被并发 runner 的 pre-suite sweep 回收。
- **AC6**：同一 `node --test` 命令跑 s01..s12 + cgroup + declared-memory-guard + oom-policy → `tests 197 / pass 196 / fail 0 / skipped 1`，exit 0。唯一 skip 是**既有豁免**：`plugin/test/full-suite-runner-cgroup.test.mjs:1809` 的 `HAS_PROD_ROUNDS`（fresh worktree 无 `.quay/verification-round.jsonl` ⇒ 无可测量对象，`not-evaluated` 而非跳过规避）。
- **AC7 / DoD#1-4（真实目标仓 claudecodeui，`--root /data/home/yale/work/claudecodeui`，`--command` 内跑真实的 `node --test --test-reporter=tap scripts/asr-mime-size-gaps-check.test.mjs`）**：
  - 轮 1（`--run-id provhomeac7`）log 读数：`PROBE-HOME=/tmp/quay-suite-provhome-MKXdYA/quay-run-provhome/home`、`PROBE-CODEX_HOME=…/home/.codex`、`PROBE-CLAUDE_CONFIG_DIR=…/home/.claude`、`PROBE-XDG_CONFIG_HOME=…/home/.config`、`PROBE-XDG_DATA_HOME=…/home/.local/share`；suite 真实跑出 `# tests 5 / # pass 5 / # fail 0`；`FINAL state=green durationMs=9936 exit=0`；`tmp-root-telemetry: created=1 reaped=1 leaked=0 evaluated=true`。
  - 轮 2（`--run-id provhomeac8`）隔离形状 `…/quay-suite-provhome-iPoO76/quay-run-provhome/home`；`FINAL state=green`，`created=1 reaped=1 leaked=0`。播种读数：`seeded 3 credential/config file(s): .codex/auth.json, .claude/settings.json, .claude.json, 1 absent`（absent = 本机不存在的 `~/.claude/.credentials.json`）。
  - **DoD#3 真实 provider 配置读取**：轮 2 的 suite 在隔离 home 内执行 `codex login status` → `Logged in using ChatGPT`，`codex-login-exit=0`（读的是播种进 `$CODEX_HOME/auth.json` 的副本；AC4 另有 fake codex 的成功读数 `codex: provider config read OK from <home>/.codex/auth.json`）。
  - **真实 home 计数**：轮前/轮后 `~/.codex/sessions` = 806 → 806，`~/.claude/projects` = 23270 → 23270（新增 0）。`find -newer <marker>` 命中的文件逐条列源：`~/.claude/projects/-data-home-yale-work-quay/<uuid>.jsonl` = 本 worker 交互会话自己的转写（cwd `/data/home/yale/work/quay`）；`~/.claude/projects/-data-home-yale-work-claudecodeui/<uuid>.jsonl` = 并发的交互式 Claude 会话（birth 20:31:24，早于本轮 20:45:56；`/data/home/yale/work/claudecodeui` 有活 claude 进程）。两者均**不是**本 suite：suite 的 `CLAUDE_CONFIG_DIR` 已隔离且当轮只跑 `node --test`。⇒ 新增文件数 0，无需例外。
  - **DoD#4**：`find /tmp -maxdepth 1 -name 'quay-run-*' | wc -l` = 0；本轮两轮的 namespace 与 temp root 均无残留（`find /tmp -maxdepth 2 -name 'quay-run-provhome*'` = 0、`quay-suite-provhome-*` = 0）。
- **AC8**：`node plugin/scripts/task-schema-check.ts tasks/gap-suite-child-provider-home-isolation.md` → exit 0（`N/A legacy (no schema marker)`，1 total / 0 fail）。`node packages/quay/bin/quay.ts task check gap-suite-child-provider-home-isolation --json`：`ready` 状态的 execute->done 门输出 `acTotal=8 / acChecked=8 / ok=true`，⛔ 该门**不输出 `missing` 键**（`missing` 只由共享 shape 判定 `artifactsComplete()` 产出）；对同一 task body 运行 `artifactsComplete()` 得 `{"shape":"proposal","complete":true,"artifacts":{"proposal":true,"ac":true,"dod":true},"missing":[]}` ⇒ `missing` 为 `[]`，且门在 8/8 全勾后 `ok:true`。
- **DoD#5 配套任务**：claudecodeui `tasks/gap-temporary-projects-cleanup-center.md` → **status: ready**（本次读取，2026-12-13）。
- **ADR-007 暗轴**：

该轴仍暗,理由:本轮未运行 archguard 仪器（analysis 未就绪）；改动仅落在 runner 内部 env 播种与一个测试文件，不新增/移动跨包依赖边，L_D/L_G 读数留待轮级架构审计。
