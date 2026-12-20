---
id: gap-semantic-report-roles-carrier
title: 新增 llm-default profile 与 semantic-extractor / report-synthesizer role，并让
  role coverage 看见常量 role
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-923
depends_on: []
goal_ac: AC-1013
---
## Proposal

GOAL-923 S1：新增 `llm-default` profile 与 `semantic-extractor` / `report-synthesizer` 两个 job role。当前 `profiles-role-coverage-check.ts:152` 只扫描 `launchArgv("…")` 字面量，而 `EXTRACTION_ROLE` / `REPORT_MODEL_ROLE` 是常量，新 role 会落在检查之外；shipped carrier 也可能漏掉它们而不红。本任务建立 role 名的单一来源，并让 shipped carrier、`quay init` 输出与 coverage checker 同时看到它们。Phase 1 不改模型：`llm-default` 的 launcher/model/DEFAULT_* 与目标 workspace 现有 `worker-default` 相同，行为应保持不变。

## Plan

1. 新增 `packages/quay/src/core/profile-roles.ts`，导出 `SEMANTIC_EXTRACTOR_ROLE = "semantic-extractor"`、`REPORT_SYNTHESIZER_ROLE = "report-synthesizer"` 与 `REQUESTED_PROFILE_ROLES`。
2. 在 `plugin/.quay/profiles.yml` 与 `packages/quay/src/init.ts` 的 `generateProfilesContent` 中加入 `llm-default` profile 与两个 role；保持两份字节一致；两个 role 只声明 `profile`/`name`，不新增权限。
3. 更新 `profiles-role-coverage-check.ts` 的 `requestedRoles()`：取「字面量扫描 ∪ `REQUESTED_PROFILE_ROLES`」，保留 A1/A2/A3 与反冗余报告。
4. 扩展 `plugin/test/profiles-role-coverage-check.test.mjs`：正臂两个 role 在 init 输出与 shipped carrier；负臂删掉任一 role 的模板声明会红；常量 role 必须被 checker 看见。
5. 不删除任何现有 role；不改任何 model/env 值；不新增 driver kind。

## Acceptance Criteria

- [x] `node --test plugin/test/profiles-role-coverage-check.test.mjs` exit 0；测试断言 init 输出与 shipped carrier 都含 `semantic-extractor` / `report-synthesizer`，且删掉任一 role 的负臂会红。
- [x] `node --experimental-strip-types plugin/scripts/profiles-role-coverage-check.ts --check --json` exit 0，输出里两个 role 同时在 requested 与 declared 集合中。
- [x] `node -e "const fs=require('fs');const a=fs.readFileSync('plugin/.quay/profiles.yml','utf8');const b=fs.readFileSync('packages/quay/src/init.ts','utf8');if(!a.includes('semantic-extractor')||!a.includes('report-synthesizer')||!b.includes('semantic-extractor')||!b.includes('report-synthesizer'))process.exit(1)"` exit 0。

## DoD

- [x] 真实 `quay init` 到一个临时目录，产出的 `.quay/profiles.yml` 含两个 role，且与 `plugin/.quay/profiles.yml` 字节一致（由测试断言）。
- [x] coverage checker 的正臂与至少两个负臂（删 `semantic-extractor` / 删 `report-synthesizer`）都有读数；负臂 exit 1。
- [x] 不删除任何现有 role，不改任何 model 值，不新增 driver kind。

## Touches

- packages/quay/src/core/profile-roles.ts
- packages/quay/src/init.ts
- plugin/.quay/profiles.yml
- .quay/profiles.yml
- plugin/scripts/profiles-role-coverage-check.ts
- plugin/test/profiles-role-coverage-check.test.mjs
- plugin/test/launch-settings.test.mjs
- plugin/test/quay-init-characterization.test.mjs
- tasks/gap-semantic-report-roles-carrier.md

## Evidence

2026-12-20，worktree `/data/home/yale/work/quay-worktrees/gap-semantic-report-roles-carrier`（branch `task/gap-semantic-report-roles-carrier`），实现提交 `d7c536c3c`，测试隔离修复提交 `34107680d`。

- AC1 `node --no-warnings --experimental-strip-types --test --test-reporter=tap plugin/test/profiles-role-coverage-check.test.mjs` → `# tests 14 / # pass 14 / # fail 0`，exit 0。新增正臂 `GOAL-923 — a real init lays down both batch job roles, in BOTH carriers`（断言真实 `quay-init.sh` 产出的 carrier 与 shipped carrier 都含两个 role，且 role 体只有 `profile`/`name`）。
- AC2 `node --no-warnings --experimental-strip-types plugin/scripts/profiles-role-coverage-check.ts --check --json` → exit 0；读数 `{"requestedHas":[true,true],"initHas":[true,true],"shippedHas":[true,true],"status":"pass"}`（`requested`/`initRoles`/`shippedRoles` 三集合同时含两个 role，`missingFromInit`/`missingFromShipped`/`divergent` 均空）。
- AC3 指定的 `node -e …` 检查 → exit 0（两个 role 名同时出现在 shipped carrier 与 init 模板源）。
- DoD1 真实 init：`bash plugin/scripts/quay-init.sh --root <tmp>/proj --plugin-root <wt>/plugin --test-command "node --test"` → exit 0；产出 `.quay/profiles.yml` 的 `llm-default`/`semantic-extractor`/`report-synthesizer` 在第 29/93/96 行，且与 `plugin/.quay/profiles.yml` 仅差项目名前缀（`identical_modulo_prefix=true`；同一形状另由测试 `the produced carrier is the shipped template, differing only by the role-name prefix` 断言）。
- DoD2 checker 正臂 exit 0；负臂 `删 init 模板的 semantic-extractor` 与 `删 shipped carrier 的 report-synthesizer` 各 exit 1，还原后 exit 0 —— 测试 `GOAL-923 — dropping either batch role's declaration reds the coverage checker`（4 次真实 checker 调用）通过；`plugin/scripts/checker-mutation-cases/profiles-role-coverage-check.sh` 的 baseline/RED-1..RED-4/NOT-EVALUATED/restore 七项读数全部符合预期（脚本 exit 0）。
- DoD3 `git diff develop -- plugin/.quay/profiles.yml .quay/profiles.yml` = 新增 58 行、**删除 0 行**（无 role 被删、无 model 值被改）；diff 未触碰任何 driver 文件（未新增 driver kind）。
- 常量可见性负控制：对只含一个无 launchArgv 调用点的合成 plugin 根，`literalRequestedRoleSet()` 不含两个新 role（`false`），`requestedRoleSet()` 含（`true`）——「checker 看见常量 role」不是字面量扫描顺带完成的。
- 首轮 scoped 门读数（真实失败，已修）：`STATIC_CHECK_FAILED: test-isolation-check exit=1`，两条新违规 `plugin/test/profiles-role-coverage-check.test.mjs:live-data-dir-write`（copyFileSync 的**第一个实参**在检测器里是写入目标，而本次它其实是 live `.quay/` 源）与 `shared-root-mkdtemp`（scratch 曾 mkdtemp 在检出旁）。修复：scratch 改回本文件既有的 `mkdtemp(os.tmpdir())` 约定，fixture carrier 用 `writeFileSync(target, readFileSync(source))` 还原、两份原始文本各读一次。复跑 `test-isolation-check.sh <wt>` → `PASS: all 16 violation(s) are baselined`（基线只减不增，未新增条目）。
- Plan 偏差（1 处，已核）：Plan 第 2 条只点名 `plugin/.quay/profiles.yml` 与 init 模板；但 `plugin/test/profile-policy.test.mjs` 已有可执行不变量「shipped role 键集 == dev-tree role 键集」，只改 shipped 会红 ⇒ 同步写入 dev-tree 根 `.quay/profiles.yml`（已进 `## Touches`），两份 carrier 仍只差 launcher/model 取值。
- 构建前置（踩坑记录）：本 worktree 的 `dist` 由 dispatch-worktree-setup 从主检出复制，内容落后于源码 ⇒ 必须先跑真实构建（`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`）再跑测试；否则 `quay-init.sh` 走 vendored dist，init 输出仍是旧 role 集（本轮实测：未重建时测试红在「init-produced carrier 缺 semantic-extractor」）。
- **suite 红的真因与修复（2026-12-20 续做轮，本任务 delta 的连带 pin，不是环境噪声）**：上一轮 fan-in 全量 suite 报 2 个失败，两个都直接由本任务的预期 delta 引起，delta-relatedness 的 one-hop import 判「UNRELATED」在本例是**假阴性**（两个测试都读本任务改写的 `.quay/profiles.yml`/init 模板）：
  - `plugin/test/launch-settings.test.mjs:107` `AssertionError: role names must be distinct`（`9 !== 7`）：该测试把「role 名互不相同」与「恰好 7 个 role」混写在一个 `new Set(names).size === 7` 里；新增两个 role 后 names = 9。修复：两个新 role 进必查 role 列表，并把计数 pin 拆成 `names.length === 9`（加/删 role 必须显式改这里）+ `new Set(names).size === names.length`（消息声称的互异）。读数：`node --test plugin/test/launch-settings.test.mjs` → `# tests 15 / # pass 15 / # fail 0`。
  - `plugin/test/quay-init-characterization.test.mjs:264` `.quay/profiles.yml moved`（`8ec2d6c5…` → `c993dd46…`）：该测试按 SHA 钉死 fresh init 的封闭集表面；本任务**故意**改了 `generateProfilesContent` 的输出。修复：只重锚这一行并写明原因。独立复现：在测试同一 fixture 上真跑 `quay-init.sh`（`--repo-root <base>/ws --test-command "bash scripts/test.sh" --worktree-root <base>/wt --auto-commit-skip`）→ exit 0，产出 carrier 第 29/93/96 行含 `llm-default`/`semantic-extractor`/`report-synthesizer`，重算五个非 DIR 行：**只有 `.quay/profiles.yml` 变**（`c993dd46…`），其余四份 hash 与 pin 逐字相同。读数：`node --test plugin/test/quay-init-characterization.test.mjs` → `# tests 4 / # pass 4 / # fail 0`。
- 已知后续（不在本任务范围）：`gap-semantic-extractor-role` 把 `EXTRACTION_ROLE` 切到常量后，dev-tree 运行时从根 `.quay/profiles.yml` 解析 role；本任务已把该 profile 与两个 role 写进根 carrier，故 T2/T3 在本 workspace 可直接 resolve。

该轴仍暗,理由:本任务只新增一个零 import 的常量模块与三份 carrier 的声明/模板行，未改变任何 import 边、包结构或模块职责，L_D/L_G 无可测变化（本轮未运行 archguard）。

## Blocker

**2026-12-20T05:34:29.755Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: role names must be distinct [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/launch-settings.test.mjs,plugin/test/launch-settings.test.mjs,plugin/test/quay-init-characterization.test.mjs,plugin/test/quay-init-characterization.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：9104e0de-558b-433d-baf2-c41339c10528
