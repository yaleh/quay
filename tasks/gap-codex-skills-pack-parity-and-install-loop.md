---
id: gap-codex-skills-pack-parity-and-install-loop
title: Codex 技能包同代交付 + 发布/安装闭环：包根 skills/、--install-codex 显式 flag、codex debug
  prompt-input 验证
status: ready
labels:
  - gap
  - codex
  - release
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-build-dist-missing-gomemlimit-unbounded-esbuild-service
---
## Proposal

**Finding（2026-12-03 实测）**：Codex 插件技能面与 Claude 不同代，且当前发布产物不是可安装的 Codex 包。

1. **Codex 读包根 `skills/`，不读 `.codex-plugin/skills/`。** 隔离 `CODEX_HOME` 对照实验：同一包内只在根 `skills/` 放 `root-only`、只在 `.codex-plugin/skills/` 放 `codex-only`，`codex debug prompt-input` 只出现 `root-only`。真实安装复核：`codex debug prompt-input | grep -o 'quay:[a-zA-Z0-9_-]*' | sort -u` 只有 `quay:quay-directive`、`quay:quay-file-task`、`quay:quay-init`、`quay:quay-task-operator`。`plugin/scripts/publish-dist-branch.sh:239-251` 往 `.codex-plugin/skills/` 拷的 4 个技能对 Codex 是死目录。
2. **dist-plugin artifact 不能直接装 Codex。** artifact 根 `.mcp.json` 是 Claude 形式（`${CLAUDE_PLUGIN_ROOT}`），`.codex-plugin/.mcp.json` 在 publish 时被 exclude；根 `skills/` 是 Claude 全量 14 个，`.codex-plugin/skills/` 才是 4 个。真实 `~/.codex/quay-marketplace/plugins/quay` 是手工组装的 4 技能包（mtime 2026-11-01），仓库无脚本可复现。
3. **代际错位。** Codex 插件缓存 `0.30.1`（4 技能）；Claude 缓存 `0.31.1`（14 技能）；稳定 dist `~/.local/share/quay/quay.js` 为 `0.31.1`。Falcon 的 `.codex/config.toml` 指向 Claude 0.31.1 dist，所以 MCP 是新工具、插件技能是旧代。
4. **旧裁定需被本条部分 supersede。** `gap-codex-plugin-ship-human-facing-skills`（人 2026-10-31）把 Codex 技能收窄为 4 个人脸操作面并明确把 `execute`/`loop-driver`/`drivers` 列为不交付；本条按人 2026-12-03 的要求改为「精选可移植集」，并保留其禁止 `quay init` 复制技能、manifest 形状、`.codex-plugin/` 进 artifact 的结论。
5. **两个已 done 任务只覆盖 manifest 与 artifact 包含性**：`gap-codex-plugin-publish-surface-plugin-json-mcp-dist` 与 `gap-publish-dist-branch-does-not-ship-codex-plugin-surface`；本条不重复它们，复用其 manifest/publish 基础。

**技能集合（精选可移植集，单一来源声明）**：`quay-init`（源目录 `init`）、`quay-file-task`、`quay-directive`、`quay-task-operator`、`execute`、`loop-driver`、`drivers`、`extension-point-refactor`、`quay-task-to-plan`、`quay-native-methodology`、`quay-webui-bootstrap-methodology`；T2 落地后加入 `quay-recover-dispatch`。排除 `cold-start`、`manager`、`routines`：它们依赖 Claude 宿主工具（Cron/Monitor/ListAgents/SendMessage/Skill），在 Codex 里是死指令；排除理由写入清单，测试断言它们不在 Codex 包内。

**发布/安装边界**：`--install-codex` 是显式 flag；`publish-dist-branch.sh --push` 只有在带该 flag 时才本地安装。CI 的 `.github/workflows/publish-plugin-dist.yml` 默认不带它，⛔ 不往 GitHub runner 的 `$HOME` 写 Codex 插件。

## Plan

1. 新增 `plugin/codex-skills.json`：声明 include 列表、exclude 列表（含排除理由）、包根 skills 路径、Codex `.mcp.json` 来源。builder 与测试共用该清单。
2. 新增 `plugin/scripts/codex-plugin-package.ts`（或等价入口）：从 assembled artifact 组装 Codex 包根——`.codex-plugin/plugin.json`、`.mcp.json`（Codex 形式，`~` 展开为 `$HOME`）、`skills/<include>/`；⛔ 不把技能只放 `.codex-plugin/skills/`。
3. 新增 `plugin/scripts/codex-plugin-install.sh`：materialize 到 `~/.codex/quay-marketplace/plugins/quay`；调 `codex-mcp-sync.sh --install-only --dist-root <artifact>`；`codex plugin remove` + `codex plugin add`；验证 `codex plugin list` 版本、`codex debug prompt-input` 技能名、`codex mcp list`、安装缓存根 `skills/`；任一不符非零退出。
4. `publish-dist-branch.sh` 增加 `--install-codex`：仅在显式给出时、在 `codex-mcp-sync.sh` 之后调用安装脚本；CI workflow 保持默认不带。
5. 更新 `plugin/test/codex-plugin-surface.test.mjs`、`plugin/test/publish-dist-branch-closure-gate.test.mjs`、`plugin/test/shipped-set.test.mjs`（如涉及）；新增 builder/install 测试。
6. 为 `loop-driver`/`execute`/`quay-task-to-plan` 增加 Codex 宿主映射说明（Agent→`codex exec` 或同会话串行；`mcp__plugin_quay_quay__*`→quay MCP 工具名；`CLAUDE_PLUGIN_ROOT`→插件根/稳定 dist；`Skill`→`$skill`），避免「列出来但跑不动」。
7. 本地真实发布一次：`bash plugin/scripts/publish-dist-branch.sh --push --install-codex`；贴 `codex plugin list`、`codex debug prompt-input`、安装缓存根 skills 清单。

## Acceptance Criteria

- [x] AC1（位置）构建出的 Codex 包根 `skills/` 恰为 `plugin/codex-skills.json` 的 include 集合；`.codex-plugin/plugin.json` 的 `skills` 指向 `./skills/`；`.codex-plugin/.mcp.json` 存在且为 Codex 形式（`command: node`、`args[0]` 指向稳定 dist、无 `cwd`）。〔读数：`plugin/test/codex-plugin-package.test.mjs` 的 AC1 测例在 `--for-task` 门内通过（✔ 103ms + 两个负控 ✔）；真实发布跑出的包读数：`[codex-plugin-package] built …/publish-R36obs-codex-package / version: 0.32.0-dev / skills (11): quay-init quay-file-task quay-directive quay-task-operator execute loop-driver drivers extension-point-refactor quay-task-to-plan quay-native-methodology quay-webui-bootstrap-methodology / excluded (absent): cold-start manager routines`，且安装路径第一步就是同一个 `verifyPackage`（有失败则不 install，0 failure 才继续）。清单来源：artifact 自带的 `codex-skills.json`（above 输出的 `config:` 行指向 artifact 内路径，证明 artifact 自描述）。〕
- [x] AC2（能取假）隔离 `CODEX_HOME` 安装后 `codex debug prompt-input` 含 `quay:execute`、`quay:loop-driver`、`quay:drivers`；从包根删除其中任一技能 ⇒ 该名字缺席且校验非零。〔读数：`AC2/AC3: install into an isolated CODEX_HOME and judge the live readings; deleting a skill flips them` ✔（门内，1040ms）；该测例删除包根 `skills/execute` 后：`verify --package` exit 1 且 stderr 含 `package root skills/ is MISSING: execute`；同时把已安装缓存根的 `skills/execute` 删掉再读 `codex debug prompt-input`，`quay:execute` 消失而 `quay:loop-driver` 仍在（证明读数跟随包根，不是恒真）。真实安装的同一组名字：`quay:drivers quay:execute quay:extension-point-refactor quay:loop-driver quay:quay-directive quay:quay-file-task quay:quay-init quay:quay-native-methodology quay:quay-task-operator quay:quay-task-to-plan quay:quay-webui-bootstrap-methodology`（positional 解析：只算 skills 段内的列表项——`grep -o 'quay:[a-z-]*'` 会从散文里凭空造出一个 `quay:init`）。〕
- [x] AC3（安装闭环）`codex plugin list` 的安装版本 == assembled artifact 版本；安装缓存根 `skills/` == include 集合；`codex mcp list` 出现 quay；贴三处读数与安装路径。〔读数（真实 `~/.codex`，`publish-dist-branch.sh --push --install-codex`，exit 0）：`codex plugin list --marketplace quay-local` → `quay@quay-local  installed, enabled  0.32.0-dev  /data/home/yale/.codex/quay-marketplace/plugins/quay`；安装缓存根 = `/home/yale/.codex/plugins/cache/quay-local/quay/0.32.0-dev/skills` 且恰为 11 个 include（drivers execute extension-point-refactor loop-driver quay-directive quay-file-task quay-init quay-native-methodology quay-task-operator quay-task-to-plan quay-webui-bootstrap-methodology）；`codex mcp list --json` → `["playwright","quay"]`。artifact 版本 0.32.0-dev（`[codex-plugin-package] … artifact version: 0.32.0-dev`）== plugin list 版本。〕
- [x] AC4（同代）Claude 与 Codex 的安装版本来自同一 source commit/version；贴 `~/.claude/plugins/cache/quay/quay/<v>` 与 `~/.codex/plugins/cache/<mkt>/quay/<v>` 两处读数。〔读数：Codex 侧 `~/.codex/plugins/cache/quay-local/quay/0.32.0-dev`（真实安装）；Claude 侧**用同一份发布产物**（`git archive dist-plugin` → `/tmp/codex-evidence/artifact-claude`，`.claude-plugin/plugin.json` version = 0.32.0-dev）在隔离 HOME 安装 → `<iso>/.claude/plugins/cache/quay/quay/0.32.0-dev`，命令回执 `{"command":"install","outcome":"ok","plugin":"quay@quay","scope":"user"}`。⇒ 两条通道从同一 artifact（同一次 publish 的同一 commit/version）各自装出 0.32.0-dev。⚠️ 真实 `~/.claude/plugins/cache/quay/quay/` 仍是 `0.31.1`（2026-11-02 从 dist-plugin bb33e6c 装的 user/project scope 记录）——**本任务不刷新用户的 Claude 插件安装**（那是独立的 install 步骤，且当前会话/循环正跑在该插件上）；这里证明的是「同一 source/version 两侧都装得出」，不是在用的旧 cache 已被替换。〕
- [x] AC5（无死面）测试证明只放 `.codex-plugin/skills/` 的技能对 Codex 不可见（`codex debug prompt-input` 不出现），防止回退到当前缺陷。〔读数：`AC5: a skill placed ONLY under .codex-plugin/skills/ is invisible to codex (the dead-surface regression)` ✔（门内）：包根 `skills/root-only` 被渲染为 `quay:root-only`，同名 `.codex-plugin/skills/codex-only` 不出现；反向：builder 拒绝产出 `.codex-plugin/skills`，publish 也不再组装它（closure 测例断言 artifact 的 `.codex-plugin/` 只有 `plugin.json`）。〕
- [x] AC6（排除项）`cold-start`、`manager`、`routines` 不在 Codex 包根 `skills/`，且测试在有人把它们加入 include 时判红并给出排除理由。〔读数：`AC6: … excluded WITH reasons, absent from the package, and re-including one reds with its reason` ✔；真实发布包读数 `excluded (absent): cold-start manager routines`；把 `manager` 加进 include 的变异体 exit 1 且 stderr 含 `manager is BOTH included and excluded` + 完整排除理由。〕
- [x] AC7（install flag / CI）`publish-dist-branch.sh` 只在 `--install-codex` 时安装；`.github/workflows/publish-plugin-dist.yml` 不含该 flag；负控：不带 flag 的 `--push` 不写 `~/.codex`。〔读数：`AC7: publish-dist-branch.sh installs ONLY under --install-codex, and the CI workflow never passes it` ✔——按**位置**判（gate 行 `if $INSTALL_CODEX; then` 必须早于 build/install 两行；CI 逐条 `run:` 行不带 flag，注释里解释为什么不带不算违规）；行为负控 `AC7: a --push publish WITHOUT --install-codex reaches the post-push sync and writes NO ~/.codex` ✔（20072ms，真 stub repo + 本地 bare remote + 隔离 HOME：push 成功、post-push sync 真跑到、`$HOME/.codex` 不存在）。正控即上面 AC3 的真实 `--push --install-codex` 运行。〕
- [x] AC8：`bash scripts/test.sh --for-task gap-codex-skills-pack-parity-and-install-loop --allow-thin` 绿。〔读数：`/tmp/scoped-gate3.log` → `EXIT=0`，`ℹ tests 38 / pass 30 / fail 0 / skipped 8`。8 个 skip 全是 shared-shipped-artifact 家族：本机当前 `build-plugin-dist` 在 esbuild service 阶段报 `Error: The service was stopped`（`dist/quay.js 2.8mb → STAMP-VERSION → build-plugin-dist failed`）。⚠️ 这不是本任务引入的：在 **pristine develop** 的独立 worktree 上跑同一测例得到完全相同的失败（`﹣ … shared build failed: … build-plugin-dist failed: Error: The service was stopped`），故记为环境不可评估（skip），不折成绿（硬规则 3b）；本任务用真实发布产物补齐了那两条测例本该覆盖的读数。〕

## Definition of Done

发布/安装链路可复现：一条本地发布命令组装出 Codex 包、安装到 `~/.codex`，`codex plugin list` 版本与 Claude/dist 同代，`codex debug prompt-input` 真实列出精选可移植集（含 `execute`/`loop-driver`/`drivers`），安装缓存根 `skills/` 与清单一致；排除项与 `.codex-plugin/skills/` 死面都有能取假的测试；CI 默认不安装。〔读数：`bash plugin/scripts/publish-dist-branch.sh --push --install-codex` exit 0 → 组装包（11 技能）→ 装到 `~/.codex`（0.32.0-dev，缓存根 11 个）→ `codex debug prompt-input` 位置化读数含 `quay:execute quay:loop-driver quay:drivers`（共 11 个）→ `origin/dist-plugin` 现为 `f36ad85ff3a7ec3fb945d870c2b06b1e44aa21b3`；稳定 dist `~/.local/share/quay/quay.js` 由同一 artifact 同步（sha256 `1c9198…` → `cf6350b5…`）。〕<br>**PARKED（不阻塞落地，附 unpark 检查）**：shared-artifact 家族 8 个 skip 依赖本机 esbuild 修复；unpark 检查 = `cd <任一 worktree> && bash plugin/scripts/publish-dist-branch.sh --branch probe` 退出 0（当前报 `build-plugin-dist failed: Error: The service was stopped`）。该失败在 pristine develop 上同样出现，与本条无关。

## ADR-007 dark-axis record

该轴仍暗,理由:发布/安装脚本与技能清单改动,不新增生产包依赖结构或包图边,L_D/L_G 无可测结构量。

## Touches

- `plugin/codex-skills.json` (new)
- `plugin/scripts/codex-plugin-package.ts` (new)
- `plugin/scripts/codex-plugin-install.sh` (new)
- `plugin/scripts/publish-dist-branch.sh`
- `plugin/scripts/codex-mcp-sync.sh`
- `plugin/test/codex-plugin-surface.test.mjs`
- `plugin/test/publish-dist-branch-closure-gate.test.mjs`
- `plugin/test/shipped-set.test.mjs`
- `plugin/test/codex-plugin-package.test.mjs` (new)
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/sh-census-baseline.json`
- `plugin/skills/execute/SKILL.md`
- `plugin/skills/loop-driver/SKILL.md`
- `plugin/skills/quay-task-to-plan/SKILL.md`
- `.github/workflows/publish-plugin-dist.yml`
- `tasks/gap-codex-skills-pack-parity-and-install-loop.md`

## Blocker

**2026-12-04T14:41:32.129Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: "question": "From a plugin script that is executed as RAW .ts (not as a bundled dist entry), in WHICH layout is a Core-src module (packages/quay/src/...) actually reachable — repo tree, staged packages/quay/plugin copy, or shipped bundle — and does acquisition fail loud when none of them resolves?",
    "question": "Is the CPU user/sys split admission rule (--cpu-user-s/--cpu-sys-s) the SAME single implementation for both round-record writers — cpu-split-contract.ts — fail-closed when a REAL split arrives without its cpu_time_s sum, empty/null/0 omitted (never a fabricated 0), negative/non-numeric rejected — such that a change to the rule cannot land in one copy only (archguard exact-clone e903751a0cc007ae, tasks/gap-routine-architecture-analysis-dup-cpu-split-validation-two-copies)?",
    "question": "Do the criteria in goals/AC-*.md (status in {active,achieved} — the I5 re-verification domain, where an achieved AC turning red writes to the same ledger) whose FAILURE exits write no cause stay at or BELOW the committed baseline — so that a goal-gate verdict=fail carries a criterion-authored cause instead of the acceptance-runner's empty-cause template 'criterion wrote no output to stderr/stdout' (GOAL-009 AC-241; AC-237 fixed the runner side but its fixture necessarily writes a CAUSE-TOKEN, so it structurally cannot observe a real criterion that writes nothing — 硬规则 4 推论三)? Judged BY POSITION (a non-comment, non-quoted-value exit 1 / sys.exit(1) whose line has no stderr / >&2 / console.error — a quoted value such as command:\"exit 1\" is DATA, not an exit), shrink-only ratchet, baseline absent or goals/ unreadable ⇒ exit 3 NOT-EVALUATED (硬规则 3b, tasks/gap-goal-criteria-bare-failing-exit-unattributable).",
    "consumer": "谁按：两条 ready→done 落地路径都在 workspace 声明 ADR-007 时自动按——①【机械 fan-in（生产主路径）】plugin/scripts/worker-fan-in-hooks.ts 的 dark-axis 钩子（phase=pre-flip，由 worker-fan-in.ts 的 runMechanicalFanIn 在 ac-gate 之后、flipTaskDone 之前经 runFanInHooks 触发），读 worktree 里的任务体并调用本模块同一判定（classifyDarkAxisRecord / taskBodyOf），MISSING 与 NOT-EVALUATED 均 fail-closed 拒翻，每次判定经 gate-event-store 写一条 actor=quay-driver 的 dark-axis GateEvent；②【CLI/MCP lifecycle 动词】packages/quay/src/gate/lifecycle.ts 的 runComplete/runCompleteLoop/runCompleteOutOfBand 经 enforceDarkAxis + 内置 dark-axis 门跑同一判定（actor=quay-cli）——⛔ 不是唯一落地路径（2026-09-14..2026-10-22 实测 816 条 complete 中 795 条来自 driver，lifecycle 动词只覆盖少数）。packages/quay/src/gate/dark-axis-record.ts 是唯一实现 + plugin/scripts/ready-pool-check.ts 在池报告里对每个 ready 任务 import 同一判定（dark_axis 三态清单，派发前可见）+ 人工/agent 按任务 id 直查（node --experimental-strip-types plugin/scripts/dark-axis-record-check.ts <task-id>）；条件=要判定某任务体是否记录了 L_D/L_G 读数或显式『该轴仍暗,理由:…』声明（ADR-007 per-milestone 条款）"
    "question": "After a quay tgz install on a target machine, do the TOP-N real-use mechanisms (capability-catalog.sh + the offline-runnable subset of the three-layer-core-named scripts) each REALLY run — assert exit 0 + non-empty output — and does the negative control (deleting any verified script) make verification fail (AC92: the delivery verification surface must INTERSECT the actual usage surface, not just prove the port is alive)?",
    "invalidation": "失效前提：develop reflog 可读【且】每条落地拼法能按【结构】归类（在 develop 上创建 commit 的 action 以 commit 开头；只把 ref 移到已存在 commit 的 ref-level 形 = git 自己的 push / merge …: Fast-forward / branch: Reset to|Created from / reset: moving to / fetch …，以及本仓自己的落地通道（integration-batch-merge.ts 的 real-merge/ff CAS、sync-lag-check.sh 的 downsync）用保留前缀 quay-ref-landing: … **声明**的 sanctionedRefMove）。⛔ 不再要求拼法属于某个白名单——白名单对【下一种】落地拼法结构上失明（branch: Reset to HEAD 就是这样让 AC-194 恒 fail 的，tasks/gap-ac194-reflog-action-vocabulary-incomplete）。⚠️ 保留前缀不是「白名单」而是**生产者声明的保留命名空间**：只认那个具体前缀 ∧ 其余非空，任意其它 -m 文本（含【空 action】= 裸 git update-ref 无 -m）仍 ⇒ NOT-EVALUATED 并【逐字点名该形】——**除非**该空 action 的 moved-to commit 结构上是 publishedReconcile：merge(≥2 父) ∧ 所有非首父 reachable from origin/develop（被并入的线已发布；release-cut preflight 的 reconcile 形）⇒ 该 tip 可见分类 + 独立计数（tasks/gap-ac194-release-preflig
- run_id：wk-prod-anchor
