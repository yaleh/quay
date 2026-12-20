---
id: gap-ac1024-role-carrier-criterion-address-binding
title: AC-1024 的 role-carrier 绑定落成常驻地址对账：从 packages/quay/src/init.ts facade 派生模板
  live home，未 superseded 的 role-carrier 判据不得按路径字面量读已迁走的 init.ts
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-init-ts-names-both-batch-roles
goal_ac: AC-1024
---
## Proposal

AC-1024 本轮现场重跑为绿：`node --experimental-strip-types --input-type=module -e '…generateProfilesContent("acme")…'` 打 `roles-present`，随后 witness `node --test plugin/test/profiles-role-coverage-check.test.mjs` 15/15 pass；`quay goal gate AC-1024` 落 `verdict: pass`（treeSha `414b959b5b1606d540d278de0ff55b36c97c4a53`）。缺口不在能力，而在**绑定的持久性**：AC-1024 把 AC-1013 的「grep `packages/quay/src/init.ts`」换成了「import `generateProfilesContent` 行为」，但这条绑定只活在**一条 goal 记录的 criterion 字符串**里 —— 模板下一次搬家时，没有任何常驻读数会指出「判据的地址已经过期」，只会重演 AC-1013。

**已发生次数（硬规则 12：先给读数再谈新机制）**

1. 本 carrier 已发生 1 次：`69c3bb1e9`（"extract profiles-carrier seam out of init.ts"，3543→3079 行）把模板搬进 `packages/quay/src/init/profiles-carrier.ts` 后，AC-1013 的 criterion 立刻转红 —— `UNMET: role carrier/init generator missing packages/quay/src/init.ts:report-synthesizer`（AC-1024 origin 逐字）。
2. 本仓库同类缺陷已 12 次单独立案、逐个修一条：`tasks/gap-ac171-criterion-address-retired-goal-store-shim.md`、`gap-ac172-…`、`gap-ac174-…`、`gap-ac208-…`、以及 `gap-ac288/293/294/295/296/298/299/300-criterion-address-helper-not-landed.md`（全 done）—— 都是「某条判据的地址指向已迁走/未落地的文件」。一次修一条 = 缺陷类本身没有常驻读数（硬规则 5b）。
3. 同类已被收口过一次、形状可照抄：`plugin/scripts/criterion-carrier-inline-check.ts`（17 条 criterion 各自内联 live-web 地址推导、已漂成三种语义 ⇒ 做成「只读 criterion 位置 + fail-closed + fixture 负控」的检查器）。本任务照它的形状做 role-carrier 这一面，不发明新协议。
4. 今天仍在复发：`gap-init-ts-names-both-batch-roles`（ready，本轮在飞）的交付物就是「让 `packages/quay/src/init.ts` 含两个 role 字面量 + 在 witness 里加一条读 `init.ts` 的断言」—— 正是 AC-1024 要取代的**路径字面量**形态（本任务 `depends_on` 它，条件臂见交付物 3）。

**本任务做什么 —— 三件交付物，全部可测**

1. 新增 `plugin/scripts/role-carrier-criterion-address-check.ts`（`-check.ts` 契约：`--help` exit 0 无副作用；`helpExit` / `isDirectEntry` 走 `gate-script-base.ts`）。它读 `<root>/goals/*.md` 的 **criterion 可执行块**（YAML frontmatter 的 `criterion` 字段，⛔ 不扫 `origin`/`expect` 散文），对「role-carrier 判据」做两个**位置**判定（⛔ 不是关键词黑名单）：
   - (a) **地址绑定**：role-carrier 判据里调用 `generateProfilesContent` 所用的 import specifier，必须等于 `packages/quay/src/init.ts` facade 里该符号的 re-export 目标（当前 `./init/profiles-carrier.ts`）。派生只从 facade 读一处 ⇒ 模板再搬家时，未 re-anchor 的判据被点名：`criterion address stale: <AC> imports <A> but the facade re-exports <B>`。
   - (b) **路径字面量**：role-carrier 判据的可执行块里以路径字面量读 `packages/quay/src/init.ts`（`readFileSync` / `includes` / `grep` 等）而没有走 accessor ⇒ violation。**superseded** 的 AC 走显式豁免并**逐个具名**输出（AC-1013 是豁免项，不是漏判 —— 退役/修订 AC-1013 是人的裁定，AC-1024 origin 已写明；⛔ 本任务不改其记录）。
   - role-carrier 判据的判定用位置谓词：可执行块 **import `generateProfilesContent`** 或 **同时出现 `semantic-extractor` 与 `report-synthesizer`** 两个 role 名（取并集）。判据集内 0 条 role-carrier ⇒ `evaluated: true, violations: []`；`goals` 目录不可读 ⇒ exit 2 且输出 `NOT-EVALUATED`，⛔ 不与 0 同形（硬规则 3b）。
2. 新增 `plugin/test/role-carrier-criterion-address-check.test.mjs`：fixture 一律 `mkdtemp` 造 goals 目录（⛔ 不碰真实 `goals/`），至少五臂 —— unmutated 正控绿；未 superseded 的 `init.ts`-grep 判据红；superseded 同名判据被豁免且具名；facade 改了 re-export 目标而判据未改 ⇒ 地址臂红且消息点名两个 specifier；goals 目录不可读 ⇒ exit 2。
3. **兄弟任务收口（条件臂）**：查 `gap-init-ts-names-both-batch-roles` 落地后在 `plugin/test/profiles-role-coverage-check.test.mjs` 是否新增了「`packages/quay/src/init.ts` 必须含两个 role 字面量」的断言。加了 ⇒ 换成经 facade 调 `generateProfilesContent` 的行为臂（或删除，并在证据里记原因与原/现字节）；没加 ⇒ 不碰该文件，逐字记录该读数。

⛔ 不改 `goals/AC-1013-*.md`（含状态与判据文本）；⛔ 不把模板搬回 `init.ts`（seam 抽取是有意的）；⛔ 不对全库 271 条 criterion 做「路径可解析」普查（AC-170 已实测 68 条陈旧路径字面量 / 38+ AC，那是另一个人裁定面），本检查器只覆盖 role-carrier 一类。

<!-- dedup-ref -->
粒度决定：**separate**。开放任务 `gap-init-ts-names-both-batch-roles`（ready，本轮在飞）做的是「让 init.ts 显式点名两个 role」——方向与 AC-1024 相反（AC-1024 明确取代的就是这种路径字面量读数），不是同一交付物；它一旦完成会新增本任务收口臂要处置的那条断言，故本任务 `depends_on` 它（frontmatter），Touches 也声明同一测试文件，由调度器串行。查重读数：`grep -l '^goal_ac: *AC-1024' tasks/*.md` 命中 0；`grep -l '^goal_ac: *AC-1013'` 仅命中两个 done 任务与本任务依赖的 ready 任务。

## Acceptance Criteria

- [x] `node --no-warnings --experimental-strip-types plugin/scripts/role-carrier-criterion-address-check.ts --root . --json` exit 0，输出含 `"evaluated":true`、`"violations":[]`，且 `exempt` 里恰有一条 `{"id":"AC-1013",…}`（豁免具名；多一条或少一条都算未完成）。—— 读数: exit 0, evaluated=true, violations=[], exempt=["AC-1013"], liveHome=packages/quay/src/init/profiles-carrier.ts, criteriaRead=415
- [x] `node --no-warnings --experimental-strip-types plugin/scripts/role-carrier-criterion-address-check.ts --help` exit 0，且前后两次 `git status --porcelain` 读数一致（无副作用）。—— 读数: --help ⇒ exit 0 + 16 行 usage；前后 git status --porcelain diff 为空
- [x] `node --test --test-reporter=tap plugin/test/role-carrier-criterion-address-check.test.mjs` exit 0，TAP 输出可读到五条具名 case：正控 / `init.ts`-grep 红臂 / superseded 豁免臂 / 地址过期红臂 / goals 目录不可读 exit 2 臂（五条都在 `ok` 行里出现）。—— 读数: exit 0, TAP 10/10 ok，五臂 = ok 3 正控 / ok 4 init.ts-grep 红臂 / ok 5 superseded 豁免臂 / ok 6 地址过期红臂 / ok 7 goals 目录不可读 exit 2 臂
- [x] 负控按位置取假：把正控 fixture 的 criterion 换成 AC-1013 形态（读 `packages/quay/src/init.ts`）并去掉 supersedes 关系 ⇒ 同一入口 exit 1，输出点名该 AC id 与 `packages/quay/src/init.ts`；把 fixture 的 facade re-export 目标改成 `./init/renamed-carrier.ts`（判据不变）⇒ 地址臂 exit 1，输出同时点名 `./init/profiles-carrier.ts` 与 `./init/renamed-carrier.ts`。—— 读数: 非 superseded AC-1013 形态 ⇒ exit 1 且 stderr 点名 AC-1013 与 packages/quay/src/init.ts；facade 改 ./init/renamed-carrier.ts 而判据不变 ⇒ exit 1 且 stderr 点名 ./init/profiles-carrier.ts 与 ./init/renamed-carrier.ts
- [x] 三态可区分：只有一条无关判据的空 fixture ⇒ exit 0 且 `"violations":[]`、`"evaluated":true`；`--root` 指向不存在目录 ⇒ exit 2 且输出 `NOT-EVALUATED`；`goals/` 里 role-carrier 判据按路径字面量读 `init.ts` 且未被 supersede ⇒ exit 1。—— 读数: 无关判据 fixture ⇒ exit 0 evaluated=true violations=[]；--root 不存在 ⇒ exit 2 stderr NOT-EVALUATED；未 supersede 的路径字面量 ⇒ exit 1
- [x] 兄弟收口有 git 历史读数：`git log develop --oneline -- plugin/test/profiles-role-coverage-check.test.mjs` 找到 `gap-init-ts-names-both-batch-roles` 的对应提交后，`git show develop:plugin/test/profiles-role-coverage-check.test.mjs | grep -n "init.ts"` 的输出按条件臂处置并粘进证据（命中 ⇒ 已换成 accessor 行为臂；未命中 ⇒ 逐字记录「该断言未落地」+ 该命令 exit 与输出）。—— 读数: git log 命中 80c69a1ca gap-init-ts-names-both-batch-roles: init.ts names both batch-job roles + standing witness；git show develop:… | grep -n "init.ts" ⇒ 命中 L398 const INIT_ENTRY = path.join(...,"init.ts") 与 L400-408 的 readFileSync/includes 字面量断言 ⇒ 已换成经 facade 调 generateProfilesContent 的行为臂（原/现字节见 DoD4 读数）
- [x] 新脚本按仓库纪律登记：`bash plugin/scripts/capability-catalog.sh | tail -1` 自报 `unclassified 0`；`node --test plugin/test/capability-catalog.test.mjs plugin/test/archive-exclusion-wiring.test.mjs` exit 0。—— 读数: summary: 496 scripts | 496 declared | 0 unclassified | 489 ship（catalog exit 0）；capability-catalog.test.mjs + archive-exclusion-wiring.test.mjs ⇒ exit 0（25/25 pass）
- [x] `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1024 --json` exit 0（判据在本轮实现上仍绿；读数里粘 `evaluationRoot` 与 `treeSha`），且 `git diff develop -- goals/` 为空（本任务没有改写判据记录）。—— 读数: exit 0, verdict=pass, evaluationRoot=<任务 worktree 根>, treeSha=b4b9858386f2703280a21c7e5b682660456a5be1；git diff develop -- goals/ ⇒ 0 行

## Definition of Done

- [x] 上面每条判据都有本轮真实读数（命令 + exit + 关键输出行），不是「应该绿」；`--root .` 在【任务 worktree 根】取，输出里按 repo-relative 记录（⛔ 不 pin worktree 绝对路径）。—— 读数: 每条 AC 均附本轮命令+exit+输出行；--root . 在任务 worktree 根取，输出 repo-relative（liveHome=packages/quay/src/init/profiles-carrier.ts）
- [x] 地址臂的负控是**常驻测试臂**而非一次性叙述：另做一版「不读 facade、把 live home 写成字面量」的替代实现，它必须对「facade 已改、判据未改」**不红**，而交付版红 —— 红/绿两读数都进证据（硬规则 9 + 4b：派生量不能靠自述）。—— 读数: TAP ok 9 "ablation: a hard-coded live-home reader is green on the facade-rename fixture where the delivery reds" 绿（字面量替代实现对 facade 改名不红）而同 fixture 上交付版 report.violations.length=1（ok 6 地址臂红）；红/绿同轮
- [x] 五臂本轮全绿，且每条红臂都给过 fixture 上的真实运行输出（不是只给最终绿）。—— 读数: TAP 10/10 ok；红臂 fixture 直接输出 = AC4/AC5 两条读数（init.ts-grep exit 1、facade-rename exit 1、NOT-EVALUATED exit 2）
- [x] 兄弟收口用 git 历史取证（`git log -p -- plugin/test/profiles-role-coverage-check.test.mjs`），不是在会话里口头声明；若处置了该文件，原/现两段字节进证据。—— 读数: git log develop --oneline -- plugin/test/profiles-role-coverage-check.test.mjs ⇒ 80c69a1ca（sibling 落地）；原始字节 = develop L388-408 的 INIT_ENTRY + fs.readFileSync(INIT_ENTRY) + entry.includes(role)；现字节 = 同一位置改为 await import("../../packages/quay/src/init.ts") 取 generateProfilesContent 并对 emitted 模板断言两个 role
- [x] 零越界：`git diff --stat develop` 只含本任务 `## Touches` 里的路径；`goals/`、`packages/quay/src/init.ts`、`packages/quay/src/init/profiles-carrier.ts` 无改动。—— 读数（续轮接线后重测）: anti-drift-touches-check --task … --worktree <WT> --merge-target develop ⇒ ANTI-DRIFT OK — 7 actual file(s), all within declared Touches (7 glob(s))（含本轮新增声明的 runner-static-gate.ts 与 checker-mutation-cases/role-carrier-criterion-address-check.sh）；registry-bare-filename-scan --check ⇒ exit 0；git diff develop -- goals/ = 0 行

该轴仍暗,理由:本任务只新增一个读 goals 的判据-地址对账检查器与其测试，不改模块依赖结构（import 边、SCC、包 fan 均不变），L_D/L_G 无本任务可归因的读数。

## Touches

- plugin/scripts/role-carrier-criterion-address-check.ts
- plugin/test/role-carrier-criterion-address-check.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/profiles-role-coverage-check.test.mjs
- plugin/scripts/runner-static-gate.ts
- plugin/scripts/checker-mutation-cases/role-carrier-criterion-address-check.sh
- tasks/gap-ac1024-role-carrier-criterion-address-binding.md

## Evidence

### 2026-12-21 续轮 — 上次 exited-not-landed 的 true cause 与处置

上一轮的交付物本身全绿（AC1–AC8 读数均在本体内），红的是**仓库级节奏判据**：新检查器在
`plugin/scripts/capability-catalog-declarations.json` 里登记为 `按需`，而 `rhythm-consumer-check`
判据2 要求每个 `按需` 机制声明 CONSUMER 行（「按需」=「无人」）⇒ exit 1 ⇒ `run_static_checks`
fail-closed ⇒ suite 0/775 从未开跑（true-cause log:
`.quay/fan-in-suite-gap-ac1024-role-carrier-criterion-address-binding~wk-prod-anchor~1797794622507-4501a2.log`，
`STATIC_CHECK_FAILED: rhythm-consumer-check exit=1`）。

修法不是补一句 CONSUMER 文字（一个真没人按的判据靠声明过闸 = 硬规则 9 的形态），而是把它做成
**每轮**读数 —— 本任务的命题就是「常驻地址对账」，sibling `criterion-carrier-inline-check.ts` 已是这个形状：

- `capability-catalog-declarations.json`：CADENCE `按需`→`每轮` + CONSUMER 行（谁按=`scripts/test.sh`
  的 run_static_checks 每轮按，登记在 `runner-static-gate.ts`；条件=判「有没有 role-carrier 判据按路径
  字面量读已迁走的 `init.ts`，或其 import specifier 与 facade re-export 目标脱钩」）。
- `runner-static-gate.ts`：新增 `run_checker "role-carrier-criterion-address-check" …` + `@static-tier change` /
  `@static-object packages/quay/src/init.ts packages/quay/src/init/profiles-carrier.ts
  plugin/scripts/role-carrier-criterion-address-check.ts plugin/test/role-carrier-criterion-address-check.test.mjs`
  （⛔ 刻意不登记 `goals/` —— 目录 glob 会把该面整个由 doc 翻成 CODE，同 sibling 行上方的实证坑）；
  `@checker-count 70`→`71`。
- `checker-mutation-cases/role-carrier-criterion-address-check.sh`：双向控制 —— baseline 绿 → 路径字面量
  注入红 → 还原绿 → **facade 改 re-export 目标而判据不变**红 → 还原绿 → goals/ 缺席 exit 2。第三条红臂
  正是地址臂的消融：把 live home 硬编码成字面量的实现**在这一臂保持绿**，故该红臂把「派生」与「自述」分开。

本轮读数（全部在任务 worktree 根取；输出 repo-relative）：

- `node --no-warnings --experimental-strip-types plugin/scripts/rhythm-consumer-check.ts --root .` ⇒ **exit 0**；
  判据1 249 judged / 0 violation，判据2 240 judged / 0 violation（修前同一命令 exit 1，判据2 RED 点名
  `role-carrier-criterion-address-check.ts: 按需 without a CONSUMER row — 「按需」=「无人」`）。
- `node --no-warnings --experimental-strip-types plugin/scripts/checker-count-drift-check.ts --root .` ⇒
  **exit 0**，`runner-static-gate.ts:run_static_checks — declared 71, measured 71`。
- `bash plugin/scripts/checker-mutation-check.sh --check --only role-carrier-criterion-address-check` ⇒
  **exit 0**，`MUTATION role-carrier-criterion-address-check: pass`；checkers_total 90 /
  checkers_with_mutation 90 / uncovered 0 / stayed_green 0 / always_red 0。
- `node --test --test-reporter=tap plugin/test/role-carrier-criterion-address-check.test.mjs` ⇒ **exit 0**，
  `# tests 10 / # pass 10 / # fail 0`（接线后 AC3 仍绿）。
- `node --no-warnings --experimental-strip-types plugin/scripts/role-carrier-criterion-address-check.ts --root . --json` ⇒
  **exit 0**，`evaluated=true`、`violations=[]`、`exempt=["AC-1013"]`、
  `liveHome=packages/quay/src/init/profiles-carrier.ts`、`criteriaRead=415`、`roleCarrier=2`（接线后 AC1 仍绿）。
- `bash scripts/test.sh --for-task gap-ac1024-role-carrier-criterion-address-binding --allow-thin` ⇒ **exit 0**；
  scoped 静态层列出并执行 `role-carrier-criterion-address-check`（`@static-object` 选择生效），
  `# tests 302 / # pass 302 / # fail 0`。
- `node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-ac1024-role-carrier-criterion-address-binding --worktree <WT> --merge-target develop` ⇒ **exit 0**，`ANTI-DRIFT OK: task gap-ac1024-role-carrier-criterion-address-binding — 7 actual file(s), all within declared Touches (7 glob(s))`。
- `node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <WT>` ⇒ **exit 0**（`PASS: … none in dead set (after=15)`）。
- `git -C <WT> merge --no-edit develop` ⇒ 唯一冲突 `tasks/<id>.md`，按 per-hunk 并集处置（保留本分支 `## Evidence` 与 develop 的 `## Blocker`）；合并后 `bash scripts/test.sh --for-task … --allow-thin` 重跑 ⇒ **exit 0**，`# tests 302 / # pass 302 / # fail 0`。

## Blocker

**2026-12-20T19:47:00.569Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite never started (0/775 files) — static-check red — failed checkers: rhythm-consumer-check(exit=1) (0 tests executed) — static gate failed closed on rhythm-consumer-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-ac1024-role-carrier-criterion-address-binding~wk-prod-anchor~1797794622507-4501a2.log
- run_id：wk-prod-anchor
