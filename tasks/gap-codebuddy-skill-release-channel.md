---
id: gap-codebuddy-skill-release-channel
title: CodeBuddy 技能包发布面：版本递增 + marketplace + --verify + host-doctor
  codebuddy.skills 臂 + dev 通道开关
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-codebuddy-skill-package-parity
---
## Proposal

Phase 3（人 2026-12-15 裁定，选项 C）：把 Phase 2 产出的 CodeBuddy 技能包接到发布面与 dev 通道上——版本递增、marketplace 注册、安装/`--verify` 幂等、`host-doctor` 新增 `codebuddy.skills` 臂，以及 dev 通道**开关**（release | dev | ambiguous | none | not-evaluated）。

依据：agy 实测“两个同时启用的插件携带同名 12 个技能 ⇒ 重复的同名斜杠命令”，CodeBuddy 也有 `lastWarnedAmbiguousSkillNames` 的歧义告警；因此同一时刻只能启用一个 quay 通道，dev 工作区走切换而不是第二次注册。

<!-- dedup-ref --> 与 `gap-codebuddy-skill-package-parity` 的边界：Phase 2 交付包与仓库态断言；本任务交付**机器态**（安装后的真实读数）、版本与发布接线。与 `gap-host-doctor-scheduled-machine-readings` 在 `host-doctor.ts` 相交，调度器按 Touches 串行化。

## Contract

measure codebuddy_release_channel_skills = 安装后从宿主插件树读到的 quay `SKILL.md` 数（0 → 12）
band codebuddy_release_channel_skills = 12
invariant exactly_one_channel_enabled = 任一时刻 release 与 dev 通道至多启用一个；两个同时启用必须读成 ambiguous 并判红，⛔ 不静默取其一；`host-doctor` 的 `codebuddy.skills` 三值（passed / failed / not-evaluated）不合并
invoke `bash plugin/scripts/codebuddy-plugin-install.sh --verify` 且 `node --experimental-strip-types plugin/scripts/host-doctor.ts --host codebuddy --json`
control 同时启用 release+dev ⇒ 通道读数 ambiguous 且退出非零；删除一个已安装技能 ⇒ `--verify` 红；缺 CLI ⇒ exit 3 not-evaluated
resume dev 通道切换失败可从 `codebuddy plugin list` / 安装树恢复；无长跑资源

## AC

- [x] AC1 **版本递增**：VERSION 0.37.0 → 0.38.0；`plugin/codebuddy/.codebuddy-plugin/plugin.json` 并入 `scripts/version-carriers.ts`（16 entries / 13 files）；四处手列 fixture（mutation case / stale-dist tree / stamp-version.test.ts / version-consistency-check.test.ts）同提交更新；`version-consistency-check` 绿、`quay --version` = 0.38.0-dev = `resolveVersion(VERSION,'tracked')`（见 §Verification ①）。
- [x] AC2 **marketplace + 安装**：tracked 声明 `plugin/codebuddy/.codebuddy-plugin/marketplace.json`（name `quay`，`source.path` = `.`）；装配到稳定 `<config>/plugin-packages/<marketplace>` 后 `plugin marketplace add -n <marketplace>` + `plugin install -s user quay@<marketplace>`；真机安装后 `plugin list` 出现 `quay@quay-dev / Version: 0.38.0-dev / Status: enabled`；第二次安装树 sha256 不变（②）。
- [x] AC3 **`--verify`**：真机 exit 0，逐项 PASS——plugin list enabled / 安装树 12/12 / **安装包 self-contained**（29 runtime refs + 10 `references/` pointers 在安装树内解析）/ `.mcp.json` quay 行可解析且 2 个外来 entry 未动 / source package verify 7 checks（③）。
- [x] AC4 **`host-doctor` 的 `codebuddy.skills` 臂**：正臂 12/12 ⇒ passed；负臂删一个已安装技能 ⇒ failed 并点名（`11/12 … MISSING: init`）；缺 CLI ⇒ not-evaluated exit 3；**无安装树** ⇒ not-evaluated（⛔ 不是 0/12）（④）。
- [x] AC5 **dev 通道开关**：`plugin/scripts/codebuddy-plugin-channel.sh --status|--dev|--release`，五值 `release | dev | ambiguous | none | not-evaluated`；只认 host 自己的 `codebuddy plugin list` 行集合（该命令在两条 enabled 时仍 exit 0，退出码不能当读数）；负控手工双启用 ⇒ `--status` ambiguous exit 1 且 doctor `codebuddy.channel` failed；`--dev`/`--release` 先 enable 目标再 disable 其它并**重读自证**（⑤）。
- [x] AC6 **MCP 共存**：安装后 `codebuddy mcp list` 仍 `quay … ✓ Connected`；`~/.codebuddy/.mcp.json` sha256 安装前后同为 `b23582ee…`，`chrome-devtools` / `playwright` 逐字保留；机器臂：`plugin/test/codebuddy-plugin-package.test.mjs` 的 BYTE-IDENTICAL 臂（⑥）。
- [x] AC7 **发布接线**：`publish-dist-branch.sh` 在 dist rewrite/stamp 之后用 `codebuddy-plugin-package.ts build --artifact-layout --root <artifact> --out <artifact>/codebuddy-package` 装配发布包（源码包 `codebuddy/` 的符号链接装不出技能，实测 0 SKILL.md）；`release.yml` 新增 verify 步骤（self-contained 自证 + 12 名逐名等于 artifact 自带 `hosts.json` `portableSkills` + CLI 存在时 `plugin validate`，缺失记 not-evaluated）；本地以 artifact 形状实测：`plugin validate` 通过、安装 12/12、`quay@quay` enabled（⑦）。
- [x] AC8 **取假**：portableSkills 少一项 ⇒ `--verify` exit 1 且 doctor failed（点名 init）；双通道启用 ⇒ ambiguous exit 1 + doctor failed；安装器改成整份重写 `.mcp.json` ⇒ 外来 entry 消失（三段读数见 ⑧）。

## DoD

- [x] AC1–AC8 全部通过，命令与原始输出逐字贴入 §Verification；每个变异都有“改前绿、改后红、还原后绿”的三段读数。
- [x] `bash plugin/scripts/codebuddy-plugin-install.sh --verify` exit 0 且打印 12/12；`node --experimental-strip-types plugin/scripts/host-doctor.ts --host codebuddy --json` 三态可辨（兼容 / 不兼容 / not-evaluated 各有实测读数）。
- [x] `node --test --test-reporter=tap plugin/test/host-doctor.test.mjs plugin/test/codebuddy-stage1-adapter.test.mjs` 打印 `# fail 0`（# tests 59 / # pass 58 / # fail 0 / # skipped 1）。
- [x] `bash scripts/test.sh --for-task gap-codebuddy-skill-release-channel --allow-thin` 绿（exit 0；# tests 344 / # pass 343 / # fail 0 / # skipped 1，静态闸同轮全 PASS）；`npx tsc --noEmit -p tsconfig.json` 绿（exit 0）。
- [x] 版本递增后 `version-consistency` 相关检查绿，且 `quay --version` 与 `VERSION` 一致（0.38.0-dev = resolveVersion(0.38.0,'tracked')）。

## Touches

- `tasks/gap-codebuddy-skill-release-channel.md`
- `plugin/scripts/codebuddy-plugin-install.sh`
- `plugin/scripts/codebuddy-plugin-install.ts`
- `plugin/scripts/codebuddy-plugin-package.ts`
- `plugin/scripts/codebuddy-plugin-channel.sh`
- `plugin/scripts/codebuddy-plugin-channel.ts`
- `plugin/scripts/codebuddy-stage1-selfcheck.ts`
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/publish-dist-branch.sh`
- `plugin/scripts/checker-mutation-cases/version-consistency-check.sh`
- `.github/workflows/release.yml`
- `VERSION`
- `plugin/.claude-plugin/plugin.json`
- `plugin/agy/plugin.json`
- `plugin/VERSION`
- `plugin/README.md`
- `plugin/codebuddy/.codebuddy-plugin/plugin.json`
- `plugin/codebuddy/.codebuddy-plugin/marketplace.json`
- `plugin/vendor/quay/package.json`
- `.codex-plugin/plugin.json`
- `delivery-manifest.json`
- `package-lock.json`
- `packages/quay/package.json`
- `packages/quay-native/package.json`
- `packages/quay-github/package.json`
- `packages/quay-backlog/package.json`
- `scripts/version-carriers.ts`
- `scripts/version-consistency-check.test.ts`
- `scripts/stamp-version.test.ts`
- `plugin/test/host-doctor.test.mjs`
- `plugin/test/codebuddy-stage1-adapter.test.mjs`
- `plugin/test/codebuddy-plugin-package.test.mjs`
- `plugin/test/codex-mcp-sync-detached-stale-dist.test.mjs`
- `docs/references/host-onboarding-new-coding-agent.md`

## Verification

Host: CodeBuddy CLI 2.191.3（本会话开始时为 2.191.2，运行中 CLI 自更新；两处读数都标注了版本）。worktree `/home/yale/work/quay-worktrees/gap-codebuddy-skill-release-channel`。

① 版本（AC1）
```
$ node --experimental-strip-types scripts/version-consistency-check.ts
VERSION-CONSISTENCY: OK
  source: VERSION = 0.38.0
  expected: every carrier == resolveVersion(VERSION,'tracked') == 0.38.0-dev
  plugin/codebuddy/.codebuddy-plugin/plugin.json          0.38.0-dev == resolveVersion(VERSION,'tracked')
  …
All 16 carriers == resolveVersion(VERSION,'tracked') == 0.38.0-dev (over 13 files; suffix policy: all-suffixed)
$ node packages/quay/bin/quay.js --version
0.38.0-dev
$ bash plugin/scripts/checker-mutation-cases/version-consistency-check.sh /tmp/vc-work   # exit 0（绿基线，Inject 1–9）
```

② marketplace + 幂等（AC2）
```
$ bash plugin/scripts/codebuddy-plugin-install.sh --marketplace quay-dev
PASS: codebuddy plugin marketplace add /home/yale/.codebuddy/plugin-packages/quay-dev -n quay-dev: ✔ Marketplace 'quay-dev' added successfully
PASS: codebuddy plugin install -s user quay@quay-dev: ✔ Successfully installed plugin: quay@quay-dev.
$ codebuddy plugin list
Installed plugins:

  > quay@quay-dev
    Version: 0.38.0-dev
    Scope: user
    Status: enabled
# 第二次安装后的安装树 sha256：
install-tree sha256 before 2nd install: 7512918a475a79e8046be00918ff86651940badc3c9f700bc7b213efa5b9a58e
install-tree sha256 after  2nd install: 7512918a475a79e8046be00918ff86651940badc3c9f700bc7b213efa5b9a58e
```

③ `--verify`（AC3）
```
$ bash plugin/scripts/codebuddy-plugin-install.sh --verify
PASS: codebuddy plugin list carries quay as enabled (> quay@quay-dev)
PASS: install tree: 12/12 declared skills carry skills/<name>/SKILL.md under /home/yale/.codebuddy/plugins/cache
PASS: installed package /home/yale/.codebuddy/plugins/cache/quay-dev/quay/0.38.0-dev: 12/12 declared skills in quay@quay-dev …; closures — 29 runtime reference(s) in 7 file(s) of 12 skill(s) resolve against the package itself (0 published-form + 16 source-form) | 10 references/ pointer(s) across 3 skill(s) resolve inside their own skill directory
PASS: MCP row: mcpServers.quay -> /home/yale/.local/share/quay/quay.js (resolves; 2 other entries left untouched: chrome-devtools playwright)
PASS: source package verify: 7 check(s) passed (12/12 declared skills present)

=== RESULT: PASSED (exit 0) ===
```

④ `host-doctor` 三态（AC4/AC5）
```
# 正臂（真机）：codebuddy.skills = passed，12/12
# 负臂（隔离 config，删掉已安装的 execute）：codebuddy.skills = failed —
#   "11/12 declared skills in quay@quay-dev at … — package.skillsDelivered: 11/12 declared skills present; MISSING: execute"
# 缺 CLI：codebuddy.skills = not-evaluated / codebuddy.channel = not-evaluated，整体 exit 3
#   "codebuddy CLI absent — a missing client is not a pass (the installed package cannot be judged)"
# 无安装树：codebuddy.skills = not-evaluated "…carries no installed quay package — there is no install tree to read (⛔ an absent tree is not 0/12 delivered)"
```

⑤ 通道（AC5）——隔离 config，两条通道都已安装：
```
--- 双启用负控 ---
ENABLED  quay@quay 0.38.0-dev (user)
ENABLED  quay@quay-dev 0.38.0-dev (user)
channel: ambiguous — 2 quay channels enabled at once (quay@quay, quay@quay-dev) — two enabled copies load duplicated same-name skills
=== CHANNEL: AMBIGUOUS (exit 1) ===
# doctor: failed codebuddy.channel — "2 quay channels enabled at once …" | host verdict: incompatible | exit 1
--- 切到 dev ---
PASS: plugin enable quay@quay-dev (exit 0)
PASS: plugin disable quay@quay (exit 0)
re-read: quay rows: quay@quay[disabled 0.38.0-dev], quay@quay-dev[enabled 0.38.0-dev]; enabled quay@quay-dev 0.38.0-dev (dev marketplace)
=== CHANNEL: DEV (exit 0) ===
--- 切到 release ---
PASS: plugin enable quay@quay (exit 0)
PASS: plugin disable quay@quay-dev (exit 0)
=== CHANNEL: RELEASE (exit 0) ===
```

⑥ MCP 共存（AC6）
```
before install: sha256 b23582eec1b3d10e90982e8f7da4b8240174ef013c3162cf113e7913c3bb815e  /home/yale/.codebuddy/.mcp.json
after  install: sha256 b23582eec1b3d10e90982e8f7da4b8240174ef013c3162cf113e7913c3bb815e  /home/yale/.codebuddy/.mcp.json
$ codebuddy mcp list
quay: node /home/yale/.local/share/quay/quay.js mcp - ✓ Connected
chrome-devtools: npx -y chrome-devtools-mcp@latest --headless --isolated --no-usage-statistics - ✓ Connected
playwright: npx -y @playwright/mcp@latest - ✓ Connected
```

⑦ 发布接线（AC7）——artifact 形状（`rsync -a plugin/ /tmp/artifact/`）：
```
$ node --experimental-strip-types plugin/scripts/codebuddy-plugin-package.ts build --artifact-layout --root /tmp/artifact --out /tmp/artifact/codebuddy-package
  PASS  package.skillsDelivered: 12/12 declared skills present
  PASS  package.runtimeClosure: 29 runtime reference(s) in 7 file(s) of 12 skill(s) resolve against the package itself
  PASS  package.referencesClosure: 10 references/ pointer(s) across 3 skill(s) resolve inside their own skill directory
  PASS  package.mcpDeclaration: … same mcpServers.quay=true
=== RESULT: PASSED (exit 0) ===
$ codebuddy plugin validate /tmp/artifact/codebuddy-package      # valid:true（仅 warning：plugins[0].version recommended）
$ codebuddy plugin marketplace add /tmp/artifact/codebuddy-package -n quay
$ codebuddy plugin install -s user quay@quay
✔ Successfully installed plugin: quay@quay.
$ find /tmp/artifact-config/plugins/cache -name SKILL.md | wc -l
12
```
反面对照（为什么发布包必须从 artifact 装配，不能直接用 `codebuddy/` 源包）：对符号链接的源包做 marketplace 安装后 `find …/cache -name SKILL.md | wc -l` = **0**（宿主按原样复制链接，链接在 cache 里失效）。

⑧ 变异三段读数（AC8）
```
M1 portableSkills 少一项（drop init）
  改前：PASS install tree 12/12；PASS installed package …
  改后：FAIL installed package … package.manifestSkills: … declaration has 11; UNDECLARED: init | package.skillsDelivered: … UNDECLARED: init
        === RESULT: FAILED (exit 1)；doctor codebuddy.skills = failed
  还原：回到 PASS 12/12

M2 双通道同时启用
  改前：channel release / dev（各一次读数）
  改后：channel ambiguous，exit 1；doctor codebuddy.channel = failed
  还原：--dev / --release 各切换一次，重读皆单通道

M3 安装器整份重写 .mcp.json
  改前：安装前后 .mcp.json sha256 相同（60d24b94…），MCP row = "1 other entry left untouched: foreign-entry"
  改后：sha256 a257a44e… → a2eafd60…，entries 只剩 ['quay']，MCP row = "0 other entries left untouched: (none)"；
        机器臂 plugin/test 的 BYTE-IDENTICAL 用例由 pass 转 fail（17 tests / 1 fail）
  还原：sha256 不变、foreign-entry 回位、17 tests / 0 fail
```

静态/单元
```
$ node --test --test-reporter=tap plugin/test/host-doctor.test.mjs plugin/test/codebuddy-stage1-adapter.test.mjs
# tests 59 / # pass 58 / # fail 0 / # skipped 1
$ node --no-warnings --test plugin/test/codebuddy-plugin-package.test.mjs
# tests 17 / # pass 17 / # fail 0
$ npx tsc --noEmit -p tsconfig.json      # exit 0
$ node --experimental-strip-types plugin/scripts/capability-catalog.ts --table | tail -1
summary: 471 scripts | 471 declared | 0 unclassified | 464 ship
$ node --experimental-strip-types plugin/scripts/instrument-failure-check.ts --gate
instrument-failure-check --gate: PASS — 5/5 families mechanically detectable, no shrink-only violation
$ bash scripts/test.sh --for-task gap-codebuddy-skill-release-channel --allow-thin
… static checks all PASS …
ℹ tests 344 / ℹ pass 343 / ℹ fail 0 / ℹ skipped 1
EXIT=0
```

## Dark axes (ADR-007)

- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 over 696 files / 2129 edges (plugin/scripts/import-graph-check.ts --json, verdict.ok=true) — this task adds no cross-package dependency: the new code is two plugin scripts importing only sibling plugin modules, and the version-carrier table gained one plugin/-scoped entry.