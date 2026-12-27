---
id: gap-ac1020-coldstart-real-project-roots
title: 生产 cold-start 载体的多 workspace 读数由入参个数派生的 kind 标签决定而非验证：让 producer
  验证真实项目根、例程可声明它们，并把 ≥2 个真实项目根跑进 warmup.workspaces[]（AC-1020）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1020
---
## Proposal

**去重与粒度（先做，不留悬案）**

- 机制词去重（2026-12-20 本轮实测，含 `needs-human`）：
  - `grep -rlE '^goal_ac: *AC-1020' tasks/` ⇒ **0** —— 没有任何任务声明本 AC（也无 `needs-human` 认领）。
  - `grep -rlE '真实项目根|real project root|operator-supplied' tasks/` ⇒ 1：`gap-web-ui-pages-carry-no-host-project-identity.md`（机制是 Web UI 页面缺宿主项目身份，不是「根是否真实」）。
  - `grep -rl 'coldstart_carrier' tasks/` ⇒ 1：`gap-meta-coldstart-carrier-standby-routine-missing`（done；机制是「把生产者登记进 driver 例程表」，与本任务的「根真实性判定」不同）。
  - `grep -rl 'generated-fixture' tasks/` ⇒ 0。
- <!-- dedup-ref --> 同文件近邻 `gap-meta-runcoldstartcarrierround`（`ready`，`goal_ac: AC-1021`）也改 `plugin/scripts/coldstart-carrier-routine.ts`，但它的机制是 gate ④ 的 `producerSha` 新鲜度比较；本任务是「真实根验证 + 声明面 + 接线」。**separate**：验收独立、AC 不同、该任务已 ready 即将派发；合并会把两个 AC 的验收搅在一起。调度器按 Touches 串行该文件，代价可接受。
- 粒度：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches … --json` 的 `peers[]` 只有上面这一条，无第二个可合任务（`mentions[]` 里的 `gap-ac1012-report-carrier-producer-binding` 只是散文提及，未声明该文件）。

**缺口读数（2026-12-20 实测，逐字）**

1. AC-1020 的 criterion 当时 **exit 1**（criterion 由脚本从 `goals/AC-1020-*.md` 的 frontmatter 程序化取出，未手抄）：

```
$ bash -c "<从 goal 记录读出的 criterion>"
UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces
EXIT=1
```

2. **`kind` 是由入参个数派生的标签，不是测量**：旧 `coldstart-warmup-carrier.ts` 的
   `kind: options.workspaces && options.workspaces.length >= 2 ? "operator-supplied" : "generated-fixture"`
   —— 只要收到 2 个 `--workspace` 就自称 `operator-supplied`，**从不看 root 是什么**。实测：一个只有 `.quay/report-goal-920-coldstart.json` + 两个**空** `tasks/` 的根 ⇒ criterion **exit 0**（`{"workspaces":2,"realRoots":["a","b"]}`），即判据区分不了「真项目根」与「带空 `tasks/` 的目录」（硬规则 3b / 硬规则 4）。⛔ 本任务**不改** `goals/AC-1020-*.md` —— 判据是判官。
3. **例程侧没有声明面**：`parseColdstartCarrierSection` 只解析 `enabled`/`interval`；生产路径传 `{}` ⇒ 生产载体永远是 fixture 双胞胎，没有受支持的途径把真实根交给例行轮。
4. 只差三块：`options.workspaces` 已存在、fixture 分支与真实根分支都已实现，缺的是 **①验证 ②声明面 ③接线**。

**与 AC-994 的冲突必须显式处理（本任务的硬约束）**

`warmup.workspaces` 就是 production arm 的 workspace 列表（`coverageWorkspaces = (productionRun ?? …).workspaces`），AC-994 读它的派生物 `warmup.complete` / `warmup.allWorkspaces`。⇒ 把 production arm 换成真实根之后，那些根必须**真的排空**（`coverageComplete && remainingEligible === 0`），否则 `achieved` 的 AC-994 变红。⛔ 不允许为了让 AC-1020 绿而把 `complete` 的定义改软，也⛔不允许把真实根塞进不参与 `allRuns.every(completed)` 的旁路列表。

## Plan

**P1 验证（producer，`plugin/scripts/coldstart-warmup-carrier.ts`）**

新增 `verifyRealWorkspaceRoot(root)` ⇒ `{ ok, kind, evidence, reason }`，`evidence` 含 `configPresent` / `providerTasksDir` / `tasksDirInsideRoot` / `taskCount` / `realRoot`。「真实项目根」判据（全部为真才算，缺一 ⇒ `ok:false` + 具名 `reason`）：

1. `<root>/.quay/config.yml` 可读且 `loadConfig(root)` 成功；
2. 其 enabled provider 的 `tasks_dir` 解析后**落在 `<root>` 内**；
3. 该 tasks dir 存在且含 **≥1** 个任务文件；
4. `root` 的 `realpath` **不在**载体自己的 `.quay/coldstart/` scratch 内；
5. 经 Provider ABI 真读到 **≥1** 条任务。

`kind` 只由该判定给出（`ok ⇒ "operator-supplied"`）。**fail-closed**：任一 supplied 根 `ok:false` ⇒ **整组拒绝**（不静默丢坏根、不做 1 真 1 假混合），回落 fixture 并在 `warmup.reasons` 里逐根点名。

**P2 声明面 + 接线（routine，`plugin/scripts/coldstart-carrier-routine.ts`）**

- `parseColdstartCarrierSection` 接受**可选** `workspaces: [<path> …]`：非空数组、每项非空字符串，相对路径按 workspace root 解析；形状不对 ⇒ fail-closed 具名 `error`。
- `readColdstartCarrierConfig` 带回；生产路径把 `{ workspaces }` 传给 producer（不新开第二个入口、不新增脚本）。
- gate ④ 增加一条与 AC-1021 **不重叠**的 clause：carrier 里 `operator-supplied` 的根集合与当前声明解析后的根集合不一致 ⇒ 不算 `current`（否则声明改了而载体仍是 fixture，例程会一直判 current）。
- **未声明** ⇒ 保持 fixture 行为，并在 Fact 里具名 `none declared — fixtures only`，不静默。

**P3 测试（零模型成本）**：carrier 侧 N/N2/N3/N4/O；routine 侧 I/I2/J/K。

**P4 真跑（worktree 根）**：`--run --root . --workspace <peerA> --workspace <peerB> --interval-minutes 1440`，两 peer 必须先过 P1（先量 eligible 再选）。随后从 `goals/AC-1020-*.md` 读出 criterion 在同一 cwd 执行。

**P5 落地路径（运行时声明，不是 git 交付物）**：`.quay/config.yml` 在本仓库 **gitignored**（`.gitignore:649`）⇒ 声明是运行时配置、不进任务分支。⛔ 不手写 `/.quay/report-goal-920-coldstart.json`。

## AC

- [x] AC1｜**P1 验证判定可失败（producer 单测 + mutation control）**：`bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ exit 0，输出含新臂 N/N2/N3/N4/O（= P3 的 (a)–(e)）；贴 `tests/pass/fail` 计数与逐臂名。再贴 mutation control：P1 判定恒真 ⇒ (b)(c)(d) 三臂红，随后按原字节恢复并重跑回 exit 0。〔本轮 2026-12-26 复证：18/18 绿；恒真 ⇒ 13 pass / 5 fail，红臂恰 N N2 N3 N4 O；恢复后 18/18。见 Evidence〕
- [x] AC2｜**P2 声明面 + 接线 + freshness clause（routine 单测）**：`bash scripts/test.sh plugin/test/coldstart-carrier-routine.test.mjs` ⇒ exit 0，含四个声明臂与既有 A/A-negative/A2/B/C/D/D2/D3/D4/E/F/G/H 全绿；贴计数与逐臂名，并贴 `grep -c 'producerSha'` 改前/改后计数（改后 ≥ 改前）。〔本轮 21/21；producerSha 16 → 19。见 Evidence〕
- [x] AC3｜**真跑端到端（worktree 根）+ AC-1020 自己的 criterion exit 0**：`node --no-warnings --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --run --root . --workspace <peerA> --workspace <peerB> --interval-minutes 1440` ⇒ exit 0；随后用从 `goals/AC-1020-*.md` frontmatter **读出**的 criterion 在同一 cwd 执行 ⇒ exit 0 且 stdout 的 `realRoots` 恰为两个 peer 的 name；贴载体实读的 `warmup.workspaces[]` 与两个 peer 各自的 `warmupRunId` 载体路径。〔2026-12-26 达成：archguard + plantuml-js ⇒ CLI exit 0，criterion exit 0 `{"workspaces":2,"realRoots":["supplied-1","supplied-2"]}`。见 Evidence〕
- [x] AC4｜**真载体可证伪（不恒真）**：把 AC3 的载体与两个 peer 的 run 载体拷进一个临时根，逐臂只改一处后跑**同一** criterion：(a1) **1 行载体**（删掉一行真实根）⇒ exit 3 且 stderr 含 `NOT-EVALUATED: warmup.workspaces has 1 entries` —— 判据的 ≥2 行守卫先于 real-root 计数，这是正确的「未评估」，不是「不满足」；(a2) **3 行载体（2 个真实根 + 1 个 `generated-fixture`）**，删掉一个真实根 ⇒ 剩 2 行 / 1 个真实根 ⇒ exit 1 且 stderr 含 `UNMET: only 1 of 2`；(b) 把一行的 `kind` 改成 `generated-fixture` ⇒ exit 1；(c) 删掉 `warmup.workspaces` ⇒ exit 3 且 stderr 含 `NOT-EVALUATED: warmup.workspaces has`。还原后同一临时根 exit 0。逐臂贴 exit code 与 stderr 首句。**2026-12-27 人裁定：AC4(a) 拆为 (a1)/(a2)；(b)/(c)/还原不变；worker 只跑 AC4 并勾选；⛔ 不改产品代码、⛔ 不改 goals/AC-1020 判据。**〔2026-12-27 本轮实测：(a1) exit 3 / (a2) exit 1 / (b) exit 1 / (c) exit 3 / restore exit 0；见 Evidence〕
- [x] AC5｜**兄弟 AC 不退步**：在 AC3 的**同一份**载体上，从 `goals/AC-994-*.md`、`goals/AC-1005-*.md`、`goals/AC-1008-*.md` 各自读出 criterion 并逐条执行 ⇒ 三条都 exit 0；贴三条 exit code 与关键 stdout 片段。⛔ 若真实根排不空以致其中一条非 0：记读数并停泊 `needs-human`，⛔ 不改 `complete`/`allWorkspaces` 的定义来换绿。〔2026-12-26：三条全 exit 0。见 Evidence〕
- [x] AC6｜**零越界改动**：`git diff --name-only develop...HEAD` 只含 `plugin/scripts/coldstart-warmup-carrier.ts`、`plugin/scripts/coldstart-carrier-routine.ts`、`plugin/test/coldstart-warmup-carrier.test.mjs`、`plugin/test/coldstart-carrier-routine.test.mjs`、`tasks/gap-ac1020-coldstart-real-project-roots.md`；`git diff develop...HEAD -- goals/` 为空；`git status --porcelain` 为空；`grep -c '^goal_ac: AC-1020'` = 1。

## DoD

- [x] DoD1｜**真实根是可复核的，不是自报**：carrier 每行的 `evidence` 能被第三方用同一条命令重算（`loadConfig` + tasks 文件计数 + Provider 读）并逐字段等于载体；换一组 peer 重跑，根名单随之改变。〔2026-12-26 重算：archguard 174 / plantuml-js 61 逐字段相等，见 Evidence〕
- [x] DoD2｜**零第二实现**：唯一生产者仍是 `plugin/scripts/coldstart-warmup-carrier.ts`、唯一载体路径仍是 `.quay/report-goal-920-coldstart.json`；未新增脚本（`ls -A plugin/scripts | wc -l` 与 `git ls-tree develop:plugin/scripts | wc -l` 相等 = 518）；真实根的 warmup 载体仍落在**各 peer 自己**的 `.quay/semantic-cache/` 内。
- [x] DoD3｜**运行时声明记录在案**：运行时声明逐字片段进 Evidence + `.quay/config.yml` gitignored（`.gitignore:649`）⇒ 运行时声明而非 git 交付物；「未声明 ⇒ fixture + 具名」的负控制原文进 Evidence。
- [x] DoD4｜**判据的判别力落在测量上**：AC1 的 mutation control 与 AC4 的 (a1)(a2)(b)(c) 四臂与还原臂共同证明「真实根」这一读数可被改坏、且改坏后判据非 0；并列同形合成根修复前/后的两次 criterion 读数对比。

## Evidence（2026-12-26 首轮 + 2026-12-27 续做；worker `gap-ac1020-coldstart-real-project-roots`）

**2026-12-27 续做轮**：按人 2026-12-27 裁定只补 AC4（(a) 拆为 (a1)/(a2) 后逐臂实测）；⛔ 未改产品代码、⛔ 未改判据。本轮另把 develop 再次 merge 进来（分支变基后的 pre-merge 步骤见下方 AC6 复验）。

**分支状态**：`git merge develop` 在 `plugin/scripts/coldstart-warmup-carrier.ts` + 其测试冲突。**按 develop 侧解决**（`git checkout --theirs` + `git add`）：develop 已于 2026-12-23 独立落地同一 P1 机制（`6f6088bd7 coldstart carrier: VERIFY a supplied root before labelling it operator-supplied`，五条判据 + 自己的 N/N2/N3/N4/O 臂 + 拆包后的 `report/run-store/*` import），是本分支 P1 的**后继**；本分支的 P1 提交因此被 supersede。合并提交 `f1459a213`。⇒ 本分支剩余 delta 只有 P2：

```
$ git diff --name-only develop...HEAD
plugin/scripts/coldstart-carrier-routine.ts
plugin/test/coldstart-carrier-routine.test.mjs
```

合并后 `packages/**` 源变新 ⇒ 工作树内重建 dist（`packages/quay` + `packages/quay-native` 各 `node scripts/build-dist.mjs`，再 `plugin/scripts/sync-vendor.sh --sync-dist`；`git status` 无 dist/vendor 内容变化）。

### AC1（本轮实测，绿）
- `bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ **exit 0，tests 18 / pass 18 / fail 0**；逐臂 A B C D E F G H I J K L M **N N2 N3 N4 O**。
- **mutation control（本轮重跑）**：把 `verifyRealWorkspaceRoot` 的 `refuse()` 从 `ok:false`（`:1108`）改成 `ok:true` ⇒ 同一命令 **exit 1，tests 18 / pass 13 / fail 5**，红臂**恰为** N / N2 / N3 / N4 / O；`git checkout -- plugin/scripts/coldstart-warmup-carrier.ts` 按原字节恢复（`ok: false` 回到 `:1108`）后重跑 ⇒ **exit 0，18/18 绿**。

### AC2（本轮实测，绿）
- `bash scripts/test.sh plugin/test/coldstart-carrier-routine.test.mjs` ⇒ **exit 0，tests 21 / pass 21 / fail 0**；逐臂 H A A-negative A2 B B2 B3 `producer-identity mismatch bypasses the durable window once…` `forceDue — …` C D D2 D3 D4 E F G **I I2 J K**。
- `grep -c 'producerSha' plugin/scripts/coldstart-carrier-routine.ts`：merge-base `2cc4125ff` = **16** → 合并 develop 后磁盘 = **19**（≥16；多出的 3 条来自 AC-1023 的 identity 臂，gate ④ 的 `producerSha` 字段未被本任务删除）。

### AC3（本轮达成，绿）
命令（worktree 根、逐字按 AC 给出）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts \
    --run --root . --workspace /home/yale/work/archguard --workspace /home/yale/work/plantuml-js \
    --interval-minutes 1440
EXIT=0            # .quay/ac1020-probe/ac3-run2.log 末行
```

AC-1020 的 criterion（从 `goals/AC-1020-*.md` frontmatter 程序化取出，未手抄）在同一 cwd：

```
{"workspaces":2,"realRoots":["supplied-1","supplied-2"]}
EXIT=0
```

载体实读 `warmup.workspaces[]`（`kind` 由 `verifyRealWorkspaceRoot` 的测量给出，⛔ 非入参个数）：

| name | root | kind | configPresent | providerTasksDir | tasksDirInsideRoot | taskCount | realRoot | frozen | covered | remainingEligible | calls | coverageComplete |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| supplied-1 | /home/yale/work/archguard | operator-supplied | true | /home/yale/work/archguard/tasks | true | 174 | /home/yale/work/archguard | 425 | 425 | 0 | 44 | true |
| supplied-2 | /home/yale/work/plantuml-js | operator-supplied | true | /home/yale/work/plantuml-js/tasks | true | 61 | /home/yale/work/plantuml-js | 18 | 18 | 0 | 2 | true |

两个 peer 各自的 run 载体（**各根自己的** `.quay/semantic-cache/warmup/<warmupRunId>/`，host run `coldstart-production-c4-20261226070755`，`state=completed terminal=projects-drained`）：

- supplied-1 → `/home/yale/work/archguard/.quay/semantic-cache/warmup/wsw-1798268883511-1pkdeo/{run.json,snapshot.json,journal.jsonl}`
- supplied-2 → `/home/yale/work/plantuml-js/.quay/semantic-cache/warmup/wsw-1798268883748-bo1xnd/{run.json,snapshot.json,journal.jsonl}`

载体其余读数（逐字）：`warmup.allWorkspaces=true / complete=true / fairnessVerified=true / restartVerified=true`；`fairness={globalCap:4, workspaceCap:4, peakGlobalInFlight:4, perWorkspacePeak:{supplied-1:4, supplied-2:2}, admissions:46}`；`restart={completedBeforeResume:58, reattemptedAfterResume:0, callsBeforeResume:6, callsAfterResume:46, reasons:[]}`；`partialAccess.availableDuringWarmup=true`（preview `state=running complete=false covered=40/425 omitted=385 movedLatest=false`）；`report={actualClaudeMapReduce:true, citationsValidated:true, source:"model", modelCalls:4, servedModel:"v4.1flash", citations:{checked:136, invalid:0, evaluated:true}}`；`producerBinding.producerSha=4d6f6fef6aa669aa7f8a0be888eab2c1c03fc6d2`；`evaluated=true, reason=null`。唯一具名 note（不红任何 AC）：`report: the formal report was built over an INCOMPLETE frozen set: miss=0 deferred=1`（该 1 节低于抽取地板，`deferred` ≠ `miss`）。

**选根过程（保留，供复核）**：本轮第一次尝试用 `--workspace /home/yale/work/wesep-js --workspace /home/yale/work/personal-dsi` ⇒ invocation 1 `incomplete=[supplied-1] failed=[supplied-2]`，invocation 2 `state=failed terminal=workspace-failed`，`supplied-2` 的 reason 逐字：

```
launcher profile unresolved: role not found: "semantic-extractor" — .quay/profiles.yml does not declare it.
If this workspace predates the role, run `quay init --profiles-only` in the workspace root …
```

⇒ 扫描 15 个本机 workspace：声明 `semantic-extractor` 的只有 `wesep-js / archguard / meta-cc / plantuml-js` 四个（其余 11 个早于该 role，未替你改它们的 profiles）。第二轮改选**两个都声明该 role** 的根：`archguard`（426 节、fresh、全未覆盖）+ `plantuml-js`（183 节，18 节未覆盖）。⛔ 未改任何 peer 的 `.quay/profiles.yml`。

**report 臂的可达性（2026-12-22 的「结构上不可能」已退役，本轮有直接读数）**：
- 单跑真实 workspace（`quay report run --root /home/yale/work/wesep-js --model unassigned`）⇒ `phase=succeeded`、`citations 100/100 valid`、`modelCalls=1`、`servedModel=v4.1flash`、`actualTokens=122498`（12-20 的 `SCHEMA_INVALID` / `CITATION_UNKNOWN` 失败模态由 12-21 落地的 `c94db235a repair-retry + position citations` 消除）。
- 真实 workspace 的 map 按 **token** 打包（`DEFAULT_CONTEXT_TOKENS=200_000`）：99 节 → 1 个 call（wall ≈265s，贴着 producer 的 `timeoutMs=300_000`）；426 节 → 也是 1 个 call ⇒ 前 3 次 transport TIMEOUT，第 4 次成功（`modelCalls=4`），随后 reduce 136 claims 全部可回引。**观察项（不在本任务 Touches）**：map 打包只按 token 不按 wall，>~100 节的真实根只能靠重试撞过 300s；分片/超时策略归 report 臂。

### AC4（2026-12-27 续做轮实测，绿 —— 按人 2026-12-27 裁定，(a) 拆为 (a1)/(a2)）

临时根 `/tmp/ac1020-ac4-rerun-20261227T134559Z/`：把 AC3 的载体（md5 `789fa208731930aa52bbae6002720f51`，`generatedAt 2026-12-26T07:07:55.971Z`，`evaluated:true`）拷进 `<TR>/.quay/report-goal-920-coldstart.json`，两个 peer 的 run 载体按目录结构拷进 `<TR>/peers/{archguard,plantuml-js}/.quay/semantic-cache/warmup/`（`wsw-1798268883511-1pkdeo` / `wsw-1798268883748-bo1xnd`，与载体 `runs` 一致）。criterion 仍由脚本从 `goals/AC-1020-*.md` frontmatter **程序化读出**（`yaml.parse` 后断言 `id: AC-1020`），未手抄。逐臂只改一处，跑**同一** criterion（cwd = 临时根）：

| 臂 | 改一处 | exit | stderr / stdout 首句 |
|---|---|---|---|
| base | — | **0** | `{"workspaces":2,"realRoots":["supplied-1","supplied-2"]}` |
| (a1) | 1 行载体（删掉一行真实根） | **3** | `NOT-EVALUATED: warmup.workspaces has 1 entries (need >=2)` |
| (a2) | 3 行载体（2 真实根 + 1 `generated-fixture`）删掉一个真实根 ⇒ 剩 2 行 / 1 个真实根 | **1** | `UNMET: only 1 of 2 warmup workspaces is a REAL project root (declared kinds: operator-supplied,generated-fixture) — …` |
| (b) | 一行 `kind → generated-fixture` | **1** | `UNMET: only 1 of 2 warmup workspaces is a REAL project root (declared kinds: operator-supplied,generated-fixture) — …` |
| (c) | 删掉 `warmup.workspaces` | **3** | `NOT-EVALUATED: warmup.workspaces has undefined entries (need >=2)` |
| restore（原字节回拷） | — | **0** | `{"workspaces":2,"realRoots":["supplied-1","supplied-2"]}` |

- 逐臂载体与读数落在 `<TR>/arms/{base,a1-one-line,a2-three-minus-one,b-kind-flip,c-no-workspaces,restore}.json` + `run.log` + `results.json`；脚本比对 (a2) 与 base 仅 `warmup` 不同（`non-warmup identical: true`）。
- restore 先做过一次 JSON 重序列化回写（同语义，exit 0），再以 `cp` **原字节**回拷复跑 ⇒ exit 0；表内用的是原字节那一跑。
- `(a1)` 的 exit 3 是判据 `ws.length < 2` 守卫先于 real-root 计数 ⇒ 正确的「未评估」；`(a2)` 保住 2 行后由 real-root 计数给出 exit 1 —— 两条守卫各自被一次臂覆盖。
- ⛔ 未改产品代码、⛔ 未改 `goals/AC-1020-*.md` 判据：本轮 `git diff develop...HEAD -- goals/` 为空（见 AC6）。
- **落地轮另有一处产品代码改动**（与本 AC 的臂无关）：`coldstart-carrier-routine.ts` 的私有 `normalizeRoot` 体改用 `fs-path.ts#realpathOrResolve`；它是上一轮 suite 红的真因修复，见下面的「落地轮」小节。

### AC5（本轮实测，绿）
同一份 AC3 载体，三条 criterion 均从 goal 记录读出：

- AC-994 ⇒ **exit 0**：`{"producer":"coldstart-warmup-carrier","ageMinutes":21.1,"intervalMinutes":1440,"goal":"GOAL-920", …}`（`producerSha` 与磁盘 `git hash-object` 一致 ⇒ producer 身份未陈旧）
- AC-1005 ⇒ **exit 0**：`{"workspaces":2}`
- AC-1008 ⇒ **exit 0**：`{"workspaces":3,"broken":["iso-broken"],"revisionId":"prev:54fbc38503770cdd19d7eed2ba4c3ce89ae401222253674ae7859b7dd05dbf12"}`

⇒ 真实根**真的排空**（`complete/allWorkspaces` 仍真），scheduling/isolation/preview 投影不受影响；⛔ 未把 `complete`/`allWorkspaces` 改软。

### AC6（本轮复验）
- `git diff --name-only develop...HEAD` = `plugin/scripts/coldstart-carrier-routine.ts`、`plugin/test/coldstart-carrier-routine.test.mjs`（允许集合的子集；carrier 侧已由 develop 落地）。
- `git diff develop...HEAD -- goals/` = **0 行**；`git diff develop...HEAD -- .gitignore` = **0 行**；`grep -c '^goal_ac: AC-1020' tasks/gap-ac1020-coldstart-real-project-roots.md` = **1**；`git status --porcelain` = 空（真跑产物 `.quay/report-goal-920-coldstart.json` / `.quay/coldstart/` 被 `.gitignore:877-878` 覆盖；临时探针目录已在提交前移出）。

### DoD（本轮复验）
- **DoD1 重算对照**（第三方路径：`verifyRealWorkspaceRoot` 的公开入口 = `loadConfig` + `tasks/*.md` 计数 + Provider ABI 读）：`{"root":"…/archguard","ok":true,"kind":"operator-supplied","evidence":{"configPresent":true,"providerTasksDir":"/home/yale/work/archguard/tasks","tasksDirInsideRoot":true,"taskCount":174,"realRoot":"/home/yale/work/archguard"}}`、`{"root":"…/plantuml-js", … "taskCount":61 …}` —— 与载体两行**逐字段相等**。换 peer 即换根名单（12-20 的 pitlane+plantuml-js、flare-av-demo+quay-dsi、ads+flare-ext 与本轮 archguard+plantuml-js 是四组不同输入），⛔ 不是常量、也不是从声明回显。
- **DoD2**：`ls -A plugin/scripts | wc -l` = **518** = `git ls-tree --name-only develop:plugin/scripts | wc -l` = **518**（零新脚本/零新载体路径/`.gitignore` 未改）。两个 peer 的载体各在自己根内（路径见 AC3），无跨根写入。
- **DoD3**：运行时声明（逐字形式，本轮经 producer 的 `--workspace` 声明面行使；例程的 config 声明面由臂 I 钉住「声明 2 根 ⇒ producer 收到恰好 2 个解析后路径」）：

```yaml
loop:
  coldstart_carrier:
    enabled: true
    workspaces:
      - /home/yale/work/archguard
      - /home/yale/work/plantuml-js
```

`git check-ignore -v .quay/config.yml` ⇒ `.gitignore:649:/.quay/config.yml` ⇒ 运行时声明，不是 git 交付物。**负控制（本轮实测）**：`--run --root . --out <probe> --no-scale-runs --no-isolation-run --no-production-run` ⇒ exit 1、`evaluated:false`、`warmup.workspaces: []`、`reason` 以 `isolation: …not every coordinated run drained… fair…restart…` 具名逐条；「未声明」在**例程侧**具名为 `none declared — fixtures only`（臂 J）。**诚实说明**：仓根 `.quay/config.yml` 目前**没有** `coldstart_carrier:` 段（`grep -c` = 0），且本轮这对 peer 现在都已排空（archguard 425/425、plantuml-js 18/18）——把这对写进运行时声明会让下一轮 `fairness`/`restart` 读到 peak=0/无剩余工作而**把 AC-994 变红**；持久声明必须在声明时**现场量 eligible** 选 fresh 根（这正是 P4「先量 eligible 再选」的理由）。⛔ 未手写仓根载体、⛔ 不声称仓根已刷新。
- **DoD4**：判别力两向都有读数 —— AC1 的恒真判官 ⇒ N/N2/N3/N4/O 五臂红；同形合成根（两个只有空 `tasks/` 的目录）修复前 criterion exit 0 `{"workspaces":2,"realRoots":["a","b"]}`，修复后同形输入写出 `generated-fixture` 行 + 具名拒绝 ⇒ criterion exit 1（12-22 已测，本轮 AC4 的 (b)(c) 臂再次复证）。
- **ADR-007 暗轴记录**（2026-12-27 续做轮重录：上一轮把读数包在反引号里，分类器读作 MISSING 而非 RECORDED —— 现在按 `- <axis> <scope>: <key=value>` 的解析形态落盘，读数本身不变、来源仍是 `@f1459a2130c6` 的那次 archguard 扫描）：
- L_D archguard: entities=6274 relations=9297 dependency=4389 composition=804 (scope plugin/scripts @f1459a2130c6)
- L_G archguard: cycles=0 (class-scope edge-list, scope plugin/scripts @f1459a2130c6)
- 该轴仍暗,理由:package-scope 模块图在 plugin/scripts 未评估（tsAnalysis.moduleGraph absent ⇒ evaluated:false，不是「无环」）；本轮该 scope 的 delta 只有 coldstart-carrier-routine.ts 一处 import 改用既有 helper，未新增模块或边类型

### 落地轮（2026-12-27 续做）：suite 红 → 绿

上一轮 `exited-not-landed` 的 step=suite 红是 `plugin/test/fs-path.test.mjs` 的「② position — the exact body exists only in the two shipping-boundary leaves」：它判 `plugin/scripts/coldstart-carrier-routine.ts` 是该体的**第三份**副本。

- **真因（位置判定，不是关键词）**：本任务的 P2 声明面在该文件里写了一个私有 `normalizeRoot(p)`，函数体逐字是 `try { return fs.realpathSync(p); } catch { return path.resolve(p); }`；判据要求该体只存在于两个 shipping surface（`packages/quay/src/kernel/fs-path.ts`、`plugin/scripts/fs-path.ts`）。
- **修法（⛔ 不是改测试）**：`import { realpathOrResolve } from "./fs-path.ts"`，`normalizeRoot` 改为委托它（`5 insertions(+) / 7 deletions(-)`，并去掉随之不再使用的 `node:fs` import）；未新增脚本、未改判据、未改 `plugin/test/fs-path.test.mjs`。
- **复验读数（本轮逐字）**：
  - `node --test plugin/test/fs-path.test.mjs` ⇒ **tests 5 / pass 5 / fail 0**（② position 臂绿）
  - `node --test plugin/test/coldstart-carrier-routine.test.mjs` ⇒ **tests 21 / pass 21 / fail 0**（AC2 的 I / I2 / J / K 未回退）
  - `bash scripts/test.sh --for-task gap-ac1020-coldstart-real-project-roots --allow-thin` ⇒ **exit 0**
  - `registry-bare-filename-scan.ts --check --root <worktree>` ⇒ **exit 0**（`PASS: … 11 referenced script(s) + 1084 extra-kind ref(s); … none in dead set (after=15)`）
  - `anti-drift-touches-check.ts --task … --merge-target develop` ⇒ **exit 0**（`3 actual file(s), all within declared Touches (5 glob(s))`）
  - `git diff --name-only develop...HEAD`（develop = `c711f5958`）⇒ `plugin/scripts/coldstart-carrier-routine.ts`、`plugin/test/coldstart-carrier-routine.test.mjs`、`tasks/gap-ac1020-coldstart-real-project-roots.md`；`git diff develop...HEAD -- goals/` = **0 行**；`ls -A plugin/scripts | wc -l` = **519** = `git ls-tree --name-only develop:plugin/scripts | wc -l`
- **ADR-007 记录形态修复**：上一轮的 `L_D`/`L_G` 读数被包在反引号里（`  - \`- L_D …\``），`packages/quay/src/gate/dark-axis-record.ts#classifyDarkAxisRecord` 对它返回 **MISSING**（本轮实测：`darkAxisGateCheck({body}).ok === false`，`reason` 以 `MISSING — the task body records no L_D/L_G reading` 开头），会挡住 done 翻转。本轮按可解析形态重录（读数本身不变，来源仍是 `@f1459a2130c6` 的那次 archguard 扫描），重录后实测 **RECORDED**：`L_D(line 191)=[6274,9297,4389,804]`、`L_G(line 192)=[0]`，`ok=true`。

### 历史读数（落点）
2026-12-20 / 2026-12-22 两轮的全部原始读数（三次真跑的 `TIMEOUT` / `SCHEMA_INVALID` / `CITATION_UNKNOWN` 原文、AC4 的 (a1)(a2) 对照、DoD1 的 ads+flare-ext 重算表、旧 Blocker 的处置理由）**逐字保留**在 `git show develop:tasks/gap-ac1020-coldstart-real-project-roots.md`（本轮改写前的版本，`0bdfce598`）。本轮上面的读数已 supersede 其中「report 臂结构上不可能」的结论。

## Touches

- plugin/scripts/coldstart-warmup-carrier.ts
- plugin/scripts/coldstart-carrier-routine.ts
- plugin/test/coldstart-warmup-carrier.test.mjs
- plugin/test/coldstart-carrier-routine.test.mjs
- tasks/gap-ac1020-coldstart-real-project-roots.md

## Blocker

**2026-12-27T06:27:50.468Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the "realpath, else path.resolve" body must live once per shipping surface in ["packages/quay/src/kernel/fs-path.ts","plugin/scripts/fs-path.ts"]; carriers found: ["packages/quay/src/kernel/fs-path.ts","plugin/scripts/coldstart-carrier-routine.ts","plugin/scripts/fs-path.ts"] — call the canonical realpathOrResolve helper instead of re-writing it [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/fs-path.test.mjs,plugin/test/fs-path.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：f729cc1c-73f2-47e0-af31-852726f578aa
