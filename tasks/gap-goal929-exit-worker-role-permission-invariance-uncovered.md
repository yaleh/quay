---
id: gap-goal929-exit-worker-role-permission-invariance-uncovered
title: GOAL-929 充分性 insufficient：退出条件「task-worker/fix-worker 的 role/argv/tool
  许可不变」在域 AC 零覆盖（无一条以它为主语）⇒ 提 option (a)：新加一条 criterion，读真实 role 面并对立项基线逐键比对（候选
  id AC-1089；AC-1088 已被 GOAL-920 提案占用）
status: needs-human
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal（充分性 follow-up；只提案，⛔ 不改 goal store、⛔ 不翻任何 GOAL/criterion 状态）

## Proposal

**结论｜option (a)：给 GOAL-929 新加一条 criterion（候选 id `AC-1089`；`AC-1088` 已被 `gap-goal920-exit-condition5-shared-global-concurrency-fairness-uncovered` 作为候选 id 提案占用，⛔ 不复用编号），收退出条件里目前**零在域覆盖**的那一句「task-worker/fix-worker 的 role/argv/tool 许可不变」。**

### 一、当前未被覆盖的退出条件片段（逐字）

`goals/GOAL-929-semantic-batch-inference-transport-direct-http-opt-in-保守-pro.md` 的 `## 退出条件` 逐字：

> AC-1082..AC-1086 全部由各自 runnable criterion 达成；AC-1084 的质量 judge 必须给出 pass，且 AC-1086 的 opt-in 配置默认仍为 `claude-code`、fallback 可执行；task-worker/fix-worker 的 role/argv/tool 许可不变。任务 done、代码合并与 Goal achieved 独立判断；质量 judge 未通过或 token/并发证据缺失时不得以代码已合并替代。

未被覆盖的片段 = 其中第 3 分句：**「task-worker/fix-worker 的 role/argv/tool 许可不变」**。

另两个分句不是本提案的对象，理由各自具名（⛔ 不是「剩下都不管」）：
- 「AC-1082..AC-1086 全部由各自 runnable criterion 达成」是结构自指，由 5 条 AC 各自的 criterion 承接；它今天的缺口是 **AC-1086 仍 draft 且载体不存在**（`scripts/analysis/goal929-concurrency-pilot.mjs` MISSING），那是待落地的**工作**，不是可再补一条 AC 的覆盖缺口。
- 「任务 done、代码合并与 Goal achieved 独立判断」是流程不变量，已由 goal store 的 I2 ∧ sufficiency 合取与 `goalAchievedFromRecords`（`plugin/scripts/goal-driver.ts:656-660`）承接；它不是一件能被 worker 完成的工作，为它造 AC 只会造出一个「把 goal 状态再断言一遍」的空转判据。

### 二、为什么现有在域 AC 集覆盖不到它（逐条读数，不是汇总）

在域口径 = `inScopeAcsOf`（status ∈ {active, achieved, needs-human}，`plugin/scripts/goal-driver.ts:633-641`；`draft` 结构上不在域）。今天的在域集合 = AC-1082 / AC-1083 / AC-1084（achieved）+ AC-1085（active）；**AC-1086 仍 `status: draft`**。

| 在域 AC | 它的 criterion 实际读什么 | `task-worker`/`fix-worker` 命中数 |
|---|---|---|
| AC-1082 | 两条 transport 复用同一 prompt/parser/逐项校验/retry（`plugin/test/model-batch-direct-transport.test.mjs`） | **0** |
| AC-1083 | 保守 prompt 变体 + 指纹/缓存键（`plugin/test/semantic-extraction-prompt-granularity.test.mjs`） | **0** |
| AC-1084 | 三臂 claim/entity/openQ 正确性报告（`scripts/analysis/goal929-quality-judge.mjs`） | **1，且是注释不是读数**（`:70` 「not touch task-worker/fix-worker argv, roles or tool permissions」——一句话自称，⛔ 按位置判定：注释里的提及不算命中，硬规则 2） |
| AC-1085 | transport/usage/priceSource 溯源（`plugin/test/model-batch-token-provenance.test.mjs`） | **0** |
| AC-1086 | cold 16/32/64/128 并发 + opt-in 默认（`scripts/analysis/goal929-concurrency-pilot.mjs`，**今天不存在**） | expect 里**有**这句，但 AC 为 `draft` ⇒ 被 `inScopeAcsOf` 排除在判官输入之外；载体缺失 ⇒ 判据无从执行 |

**表里那两行 0 命中不是「关键词没写」，而是「载体把 role 面当 fixture 写、从不读」**：AC-1082 的载体对 `.quay/profiles.yml` 的唯一用法是 `:113` `fs.writeFileSync(path.join(root, ".quay", "profiles.yml"), …)`（临时 workspace 的 minimal fixture，只含 `llm-default` + `semantic-extractor`）；AC-1085 的载体同理（`:92`）。两者断言的 argv 是 **warmup 自己的** launcher（`:274-277` `-n quay-semantic-extractor` / `--tools ""` / `--max-turns 1`），不是 worker role 面。

⇒ 在域集合覆盖了 transport / prompt 质量 / token 溯源四个维度，**没有任何一条以 worker role 面为主语**。

**为什么 AC-1082 的绿不能当这句的证据（硬规则 4c + 3b）**：AC-1082 的 `expect` 尾句确实写着 "no task-worker/fix-worker role is changed"，但它的 executed artifact 从不读那个面 ⇒ 该子句在它自己的判据里**结构上取不到假**。把 `.quay/profiles.yml` 的 `fix-worker.name` 改掉、把 `task-worker.mcpBlacklist` 删一项，`model-batch-direct-transport.test.mjs` 依然绿（本回合 E3 的红臂就是在**同一份 reading** 上做的，不是猜）。判据点名的量在自己的判据里不存在 = 「合格」与「没查」同形。

### 三、为什么本提案能覆盖它（判据设计 + 本回合当场干跑）

不造新机械：role 面的正本已经存在——`plugin/scripts/profile-policy.ts`（`loadProfiles` / `resolveRole` / `readRoleProvenance`）+ `plugin/scripts/driver-runtime.ts`（`launchArgv` / `dispatchProvenance`，后者本就是「派发 provenance」的具名读数）。判据只是把这两处对**真实载体**跑一遍，再与**立项基线**逐键比对。

建议的三处（人可逐字改写）：

- **title**：GOAL-929 的退出不变式必须由一条 runnable 判据读真实 role 面：task-worker/fix-worker 的 role/argv/tool 许可相对立项基线逐键不变
- **criterion**：`node --test plugin/test/goal929-worker-role-invariance.test.mjs`
- **expect**：The test reads the workspace's REAL carriers — `.quay/profiles.yml` **and** the launch-settings file `launchArgv` resolves for each role — and, for roles `task-worker` and `fix-worker`, compares a named per-role/per-key surface against a baseline captured mechanically from GOAL-929's activation commit `5eee2ba77` (both blobs via `git show`; provenance = activation sha + each blob's sha256). The compared surface is the resolved role config (`profile`, `name`, `env` keys+values, `mcpBlacklist` entries, `effort`, `permissionMode`, `unset`), the declared/override provenance from `readRoleProvenance`, and the launch argv built by `launchArgv` (prompt elided); the reading records **which** settings file it resolved, so a shipped-template fallback can never masquerade as the dev-tree surface. A difference is reported as `role → key → before/after`, never a bare boolean. It also asserts `BORROWED_JOB_ROLES` in `packages/quay/src/core/profile-roles.ts` still lists `task-worker` and `fix-worker`, and that `semantic-extractor`/`report-synthesizer` remain separate roles. Three red arms must be shown at land time: (a) `fix-worker.name` changed, (b) one `task-worker.mcpBlacklist` entry removed, (c) `permissions.defaultMode` widened in the launch-settings carrier. It must not read the warmup transport surface (AC-1082/AC-1086's subject) and must not re-assert `plugin/test/profile-policy.test.mjs`'s structural properties.

**本回合干跑（同一份 reading，1 正 3 反，逐条具名；原始输出见 E3）**

| 臂 | 构造 | 读数 |
|---|---|---|
| P 正臂 | 真仓 vs 立项基线（两载体均取 `5eee2ba77`） | 两 role **完全相同** ⇒ 不变式今天成立，且 reading 可用 |
| N-a | `fix-worker.name` → `quay-fix-worker-mutated` | 只有 `fix-worker` 变，定位到 argv[13] |
| N-b | `task-worker.mcpBlacklist` 删 `plantuml` | 只有 `task-worker` 的 **config 面**变（`mcpBlacklist` 3→2）；⚠️ 见 E5：`mcpRoots:null` 时 argv **看不到** 这一变化 |
| N-c | launch-settings `permissions.defaultMode` `bypassPermissions`→`acceptEdits` | 两 role 的 argv[2] 均变 |

### 四、为什么不改退出条件文本（否决 option (b) 的理由）

- 这个约束不是「多要的」：`## 非目标` 里已独立声明「不默认切换 direct transport；不改 task-worker/fix-worker 或任何工具权限」；在飞任务 `tasks/gap-model-batch-transport-rollout.md`（`goal_ac: AC-1086`，`todo`）的 Plan 步 5 与 AC③ 又各自复述一次。GOAL-929 的全部 work 都围绕 batch / `semantic-extractor` role，任何顺手改 `.quay/profiles.yml` 的动作都会直接改 worker 的 argv / tool 面 ⇒ 删掉这句等于把真实回归面放开。
- 它有独立判据、独立验收、独立失败面（role 面 vs transport 面 vs 并发面）⇒ 按 granularity 是 **separate**，不是 merge。

<!-- dedup-ref --> 关联但**不重复**：`gap-ac1044-goal929-zero-enforceable-exit-acs`（done）处理的是**激活闸**（载体不在规范检出 ⇒ 无法翻 active），不是覆盖面；`gap-model-batch-concurrency-pilot`（ready，goal_ac AC-1086）与 `gap-model-batch-transport-rollout`（todo，goal_ac AC-1086）承载 AC-1086 的并发/opt-in 面，均不提案本分句、也不新增 role 面判据；`gap-goal920-exit-condition5-shared-global-concurrency-fairness-uncovered`（needs-human）是本探针的同族先例（同一 follow-up 机制、同一 option (a) 形态），但对象是 GOAL-920 的退出条件⑤，且它已占用候选 id `AC-1088`。

granularity 判定：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches tasks/gap-goal929-exit-worker-role-permission-invariance-uncovered.md --json` 返回 `peers: []` / `mentions: []` ⇒ **separate（none found）**。

### 五、本提案的界限（⛔ 不越界）

- ⛔ 不写 `goals/*.md`、⛔ 不调 `goal write` 的任何 status 写入、⛔ 不建 criterion、⛔ 不翻 GOAL-929 或任何 AC 的状态。
- ⛔ 不改 `.quay/profiles.yml` / `.claude/launch.settings.json`（红臂全部在临时 root 的**副本**上构造，真仓两载体 `git status` 干净）。
- 产物是**一个可被人直接采纳或驳回的 criterion 提案**，不是状态变更。

## Plan

（采纳后由实现任务执行；⛔ 本任务不实现）

1. 人裁定采纳后，用**既有** goal 写入路径创建并激活候选 `AC-1089`（`criterion`/`expect` 逐字取 §三）；⛔ 本任务不写 goal store。
2. 落载体 `plugin/test/goal929-worker-role-invariance.test.mjs`：单一 reading 函数（role → 真实 role 面的具名键值），两条载体（`.quay/profiles.yml` + `launchArgv` 实际解析出的 launch-settings 文件）。
3. 基线 `plugin/test/fixtures/goal929-worker-role-baseline.json`：由脚本从 `5eee2ba77` 的**两个 blob** 机械生成（记 activation sha + 两个 blob sha256），⛔ 不手抄、⛔ 不在基线与真载体之间留第二份手维护拷贝。
4. 断言：逐 key diff 具名输出 + `BORROWED_JOB_ROLES` 两项仍在 + `semantic-extractor`/`report-synthesizer` 仍分离。
5. 三条红臂（§三 expect 的 a/b/c）+ 一条正臂（真仓 = 基线）；红臂一律在临时 root 的载体**副本**上改一处，⛔ 不改真仓文件。
6. **实现约束（本回合实测得来）**：reading 必须同时读 **config 面**与 **argv 面**，并在 `mcpRoots` 不可解析时把该维度报成**不可评估**（`NOT-EVALUATED`），⛔ 不许让 argv 静默丢掉 `mcpBlacklist` 维度——实测 `mcpRoots:null` 时删掉一项 blacklist，argv 不变而 config 面变（E5，硬规则 3b/4c）。

## Acceptance Criteria

- [x] AC1｜**触发读数在场且逐字。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-929"]`（key / since / filedAt）、含 `GOAL-929` 的两条 `goal-sufficiency` fact 逐字、以及判官缓存里该 key 的裁决时刻（§E1）。
- [x] AC2｜**未覆盖片段逐字 + 零覆盖枚举。** §一 逐字引用退出条件第 3 分句；§二 给 5 条 AC 的**逐条**读数（含 4 条 0 命中、1 条命中但是注释、AC-1086 的 `draft` + 载体 MISSING），⛔ 不是一句「都没覆盖」（§E2）。
- [x] AC3｜**候选 criterion 当场干跑，1 正 3 反各具名。** 正臂真仓 = 立项基线（两 role 均 identical）；N-a 只改 `fix-worker`、N-b 只改 `task-worker` 的 config 面、N-c 两 role 都变（§E3）。
- [x] AC4｜**「今天本来就成立」的独立读数。** `git diff 5eee2ba77 HEAD -- .quay/profiles.yml .claude/launch.settings.json` 为空，且两 blob sha256 逐字给出 ⇒ 本提案的判据今天应判**绿**，不是要求先修一个已发生的违规（§E4）。
- [x] AC5｜**`mcpRoots` 不可解析 ⇒ argv 静默丢维度**这一读数被显式记录，并写进 §Plan 步 6 作为实现约束（§E5）。
- [x] AC6｜**未改任何状态。** `git status --porcelain goals/` 为空；本任务只 `task_write` 本任务文件；未调 `goal write` / `lifecycle_*`，未创建 criterion（§E6）。

## DoD

一条可被人**直接采纳或驳回**的 criterion 提案：退出条件被覆盖的那一句逐字在场（§一）、在域 AC 的零覆盖是逐条读数而非断言（§二）、候选 `criterion`/`expect` 逐字可抄（§三）、reading 本回合 1 正 3 反跑过（§E3）、且给出「今天为什么应当绿」的独立读数（§E4）。采纳后由人创建并激活 `AC-1089`，再由实现任务落 `plugin/test/goal929-worker-role-invariance.test.mjs` + `plugin/test/fixtures/goal929-worker-role-baseline.json` 并复现三条红臂；⛔ 本任务不实现、⛔ 不写 goal store。若人驳回，须同时给出「该分句改措辞」或「该分句由哪条既有判据承接」的裁定，否则 GOAL-929 会继续停在 `insufficient`。

## Needs-Human

阻碍原因：GOAL-929 的充分性判官给出 **determinate** `insufficient`（`cause` 不适用；不是 `not-evaluated`），而退出条件第 3 分句「task-worker/fix-worker 的 role/argv/tool 许可不变」在域内**零覆盖**（§二）；且**没有任何机制消费这个 verdict**——`.quay/goal-sufficiency-followup.json` 里 GOAL-929 记了 `filedAt: 2026-12-27T16:17:40.862Z`，但 `tasks/` 里查不到对应的 follow-up 任务（§E1 末段），所以「已 filed」并不等于「有人在做」。若无人改 AC 集或退出条件，目标会一直停在 `active`。

要人裁定的三件事：

1. **采纳 / 驳回候选 `AC-1089`**（§三 的 title / criterion / expect 三处均可改；id 若与其它提案冲突由人指定，⛔ `AC-1088` 已被 GOAL-920 的提案占用）。
2. **若驳回**，须同时给出二选一：①把该分句改措辞（或从退出条件删除）；②指名它由哪条既有判据承接——否则目标继续 `insufficient`。
3. **采纳后由人**（或 `quay goal` CLI）创建并激活 `AC-1089`；⛔ 本任务不写 goal store、⛔ 不翻任何状态、⛔ 不建 criterion。

## Evidence

**求值环境**：全部读数取自 `/data/home/yale/work/quay`（当前分支 `author`），本回合当场跑；干跑脚本放在 `/tmp/goal929-role-probe/`（⛔ 不进仓、不进套件）。

### E1 触发读数（AC1）— 逐字

```
$ cat .quay/goal-sufficiency-followup.json
  "GOAL-929": { "key": "9125c8ab4a7f841179a4bd08a45900cd74b8b172025e82d0a32031377d357a9a",
                "since": "2026-12-27T15:00:02.363Z",
                "filedAt": "2026-12-27T16:17:40.862Z" }

$ .quay/goal-round.jsonl  facts, name="goal-sufficiency"
  round 1 ts=2026-12-27T15:00:28.367Z  {"sufficiency":{"goal":"GOAL-929","verdict":"insufficient"}}  state=verified
  round 1 ts=2026-12-27T16:18:18.516Z  {"sufficiency":{"goal":"GOAL-929","verdict":"insufficient"}}  state=verified

$ .quay/goal-sufficiency-cache.json  entries["9125c8ab…"] = {"verdict":"insufficient","ts":"2026-12-27T13:58:10.330Z"}
```

同轮负控制（证明判官不是恒读 `insufficient`）：`GOAL-918/GOAL-926 = covered`，`GOAL-920 = insufficient`。

⚠️ 诚实读数：该缓存裁决渲染于 `13:58:10Z`，当时在域集合 = AC-1082/1083/1084 三条（AC-1085 于 `16:17:07Z` 才 active、AC-1086 至今 draft）。判官**只落 verdict 不落理由**，本任务不替它编理由；本任务主张的是可机械证的那一半——**在任何一轮的在域集合里，都没有一条 AC 以 role 面为主语**（§二 / §E2 与该裁决时刻无关，是集合的结构性质）。

**「filedAt 有值 ≠ 有人在做」的读数**：`grep -rl "GOAL-929" tasks/*.md` 命中 6 个文件，逐条核过——`gap-ac1044-goal929-zero-enforceable-exit-acs`（done，激活闸）、`gap-model-batch-concurrency-pilot`（ready，AC-1086 载体）、`gap-model-batch-quality-judge`（done）、`gap-model-batch-conservative-omission-close`（done）、`gap-goal928-draft-subject-goal-link-never-persisted`（done，GOAL-928）、`gap-goal920-exit-condition5-shared-global-concurrency-fairness-uncovered`（needs-human，**GOAL-920**）。**没有一个是本目标这一裁决的 AC/退出条件提案** ⇒ 不构成重复立案。

### E2 零覆盖枚举（AC2）— 逐条，含位置判定

```
$ for f in plugin/test/model-batch-direct-transport.test.mjs \
           plugin/test/semantic-extraction-prompt-granularity.test.mjs \
           plugin/test/model-batch-token-provenance.test.mjs ; do
      echo -n "$f : "; grep -c "task-worker\|fix-worker" "$f"; done
plugin/test/model-batch-direct-transport.test.mjs : 0
plugin/test/semantic-extraction-prompt-granularity.test.mjs : 0
plugin/test/model-batch-token-provenance.test.mjs : 0

$ grep -n "task-worker\|fix-worker" scripts/analysis/goal929-quality-judge.mjs
70:// not touch task-worker/fix-worker argv, roles or tool permissions. It only READS tasks, the
   ⇒ 唯一命中在**注释**里（硬规则 2：按位置判定，注释不算命中）

$ ls scripts/analysis/goal929-concurrency-pilot.mjs
ls: cannot access …: No such file or directory      ⇒ AC-1086 的载体今天不存在

$ grep -m1 '^status:' goals/AC-1086-*.md
status: draft                                        ⇒ inScopeAcsOf 排除它（goal-driver.ts:633-641）
```

「载体把 role 面当 fixture **写**、从不**读**」的两处证据（这两行是 0 命中的成因，不是同义反复）：

```
plugin/test/model-batch-direct-transport.test.mjs:107-113
  const ROLE_MODEL = "fixture-role-model-1";
  fs.writeFileSync(path.join(root, ".quay", "profiles.yml"), [ "version: 1", …, "  semantic-extractor:", … ])
plugin/test/model-batch-token-provenance.test.mjs:92
  fs.writeFileSync(path.join(root, ".quay", "profiles.yml"), …)
```

### E3 候选 criterion 的干跑（AC3）— 1 正 3 反，原始输出摘要

reading 实现（干跑脚本）= `launchArgv(role, "<prompt>", root, {mcpRoots:null})`（prompt 抹掉）+ `loadProfiles/resolveRole/readRoleProvenance` 的 config 面；基线 root = 把 `5eee2ba77:.quay/profiles.yml` 与 `5eee2ba77:.claude/launch.settings.json` **两个 blob** 写进临时 root。

```
A0 activation sha: 5eee2ba77751631a7b4d7f5bb649de2ae163171d
A1 baseline carriers == HEAD carriers? true true
P  REAL vs BASELINE(activation) identical? true | per-role: task-worker=true fix-worker=true
N fix-worker-name:          identical? false | roles whose argv changed: ["fix-worker"]
      fix-worker[13] real=quay-fix-worker got=quay-fix-worker-mutated
N task-worker-blacklist:    identical? false | roles whose argv changed: ["task-worker"]
N permission-mode-widened:  identical? false | roles whose argv changed: ["task-worker","fix-worker"]
      (两 role 的 argv[2] = --settings JSON 内 permissions.defaultMode 变)
```

config 面在 blacklist 臂上的具名读数（同上，另一支干跑）：

```
task-worker: config-surface identical? false
   real.mcpBlacklist=["chrome-devtools","playwright","plantuml"] got.mcpBlacklist=["chrome-devtools","playwright"]
fix-worker : config-surface identical? true
```

⇒ 判据**能取假**，且差异定位到 role/key（⛔ 不是一句 "not equal"）。三条红臂都只在临时 root 的**副本**上构造，真仓载体未变（E4）。

### E4 「不变式今天成立」的独立读数（AC4）

```
$ git diff --stat 5eee2ba77 HEAD -- .quay/profiles.yml .claude/launch.settings.json
(空)

$ sha256(.quay/profiles.yml)                 = ecf72fc374fb4eacdd1984650e45cbbee5ea17e9e5118953a11c90d714eb25a0
$ sha256(.claude/launch.settings.json)       = 93f5af7cf5314276fadb17be42e8d45dcfd970c7eeecbb7a12ad53532e16c541
$ git log --oneline -1 -- .quay/profiles.yml = d7c536c3c profiles: add llm-default + semantic-extractor/report-synthesizer batch job roles (GOAL-923 S1)
```

⇒ 这个 AC 今天应当是**绿**的：提案要的是「把已经成立的不变式变成一条会响的读数」，⛔ 不是「先修一个已发生的违规」。

### E5 `mcpRoots` 不可解析 ⇒ argv 静默丢维度（AC5，实现约束）

同一 mutation（`task-worker.mcpBlacklist` 删 `plantuml`）下：

```
task-worker: config-surface identical? false      ← config 面看得见
             argv(mcpRoots=null)  identical? false ← 但这一支的差异来自 fixture 缺 launch.settings.json，不是 blacklist
```

干净对照（两载体**完全相同**、只差 blacklist）时 argv 的变化来自哪里是可分辨的；本节记录的风险是：`launchArgv` 的 mcp 段在 `roots` 解析不出时**整段不追加**（`driver-runtime.ts:2748-2751`），于是「blacklist 被删」与「roots 不可用」在 **argv 面同形**。⇒ 判据必须同时读 config 面，且 roots 不可用时把该维度报成不可评估（硬规则 3b：读不懂 ⛔ 不得与合格同形）。

### E6 未改任何状态（AC6）

```
$ git status --porcelain goals/
(空)
$ git status --porcelain .quay/profiles.yml .claude/launch.settings.json
(空)
```

本任务只经 `task_write`（MCP）写本任务文件；未调 `goal write` / `lifecycle_*` / `gate`；未创建任何 criterion；干跑脚本在 `/tmp/goal929-role-probe/`，不在仓内。

## Touches

- tasks/gap-goal929-exit-worker-role-permission-invariance-uncovered.md

⛔ 本任务无代码路径（产物 = 提案文本 + 当场干跑读数，不进套件），因此 Touches 只有自我单条——同族先例 `gap-goal920-exit-condition5-shared-global-concurrency-fairness-uncovered` 的 Touches 亦为自我单条。实现落点已在 §Plan 步 2/3 点名（`plugin/test/goal929-worker-role-invariance.test.mjs`、`plugin/test/fixtures/goal929-worker-role-baseline.json`），归**采纳后**的实现任务，⛔ 不进本任务 Touches。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只产出提案文本与当场干跑读数，不改产品代码的 import 边或包结构，L_D/L_G 未被测量也不适用。
