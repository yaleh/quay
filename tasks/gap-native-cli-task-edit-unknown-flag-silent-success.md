---
id: gap-native-cli-task-edit-unknown-flag-silent-success
title: native CLI task edit 静默吞未知 flag：exit 0 + "updated" 但一字未写（Core 同输入 exit 1）
status: ready
labels:
  - gap
  - defect
  - cli
parent: null
children: []
extra:
  schema: execution
---
## Finding

**native CLI 的 `task edit` 把未知 flag 静默吞掉并报成功。**

`packages/quay/src/cli/flags.ts` 的 `parseFlags()` 没有 allowlist、也不拒绝未知 flag——任何 `--foo bar` 都被接受并塞进 `flags`。Core 的 `task edit` 因此有一道地板：`packages/quay/src/cli/task-edit.ts`「一个 patch 字段都没有 ⇒ 打印 flag 清单 + exit 1」。**native 的 `task edit` 没有这道地板**：patch 为空也照样 `store.write(id, {})` 并打印 `updated <id>`。

2026-12-14 实跑（`mktemp -d` + 手写 `tasks/T1.md`，正负控制同一次执行内）：

```
$ quay-native task edit T1 --statuz done      # 拼错的 flag
updated T1
exit=0
status: todo                                   # ← 什么都没写

$ quay-native task edit T1 --status done       # 正控制
updated T1
exit=0
status: done

$ quay task edit T1 --statuz done              # Core CLI，同一个 typo
quay task edit: at least one of --title/--status/--body/--body-file/--labels/--extra/--parent/--children/--depends-on/--goal-ac/--acceptance/--append-notes is required
exit=1
```

**同一份 typo，两个表面给出相反裁决**：Core 硬报错不写，native 报成功不写。这正是硬规则 3b 的镜像——「读不懂输入」必须有一个与「合格」可区分的取值，而 native 返回的是与成功同形的输出。

**同族的第二个实例（同一次实测）**：`--body-file` 在 native 的 `task edit` 里**根本没有分支**（只处理 `--body`），Core 的 `task-edit.ts` 支持它。⇒ `--body-file` 在 native 上是**静默 no-op**：exit 0 + "updated"，正文一字未动。（ADR 的 `write`/`new`/`edit` 路径有 `--body-file` 分支，所以这是 task 路径漏了，不是全局没有。）

**成本形状**：静默 no-op 只有在回读时才发现；而回读恰恰是本项目正在修的另一条（`depends_on` 读面）。两者叠加时，「写了但没生效」与「没写」在 ABI 上同形。

## AC

- [x] AC1（负控制，贴输出）：下面这条命令必须以非 0 退出，且**不打印 `updated`**、不修改文件：`QUAY_NATIVE_TASKS_DIR=<tmp>/tasks node --experimental-strip-types packages/quay-native/bin/quay-native.ts task edit T1 --statuz done`。输出须点名未知 flag（`--statuz`）。—— 见 ## Evidence「DoD before/after」AFTER 段：exit=1、stderr 点名 `--statuz`、stdout 无 `updated`、文件 sha256 前后一致。
- [x] AC2（正控制）：同一次执行里 `--status done` 仍 exit 0 并真的写入；贴 `grep '^status:'` 两行对照。—— 见 Evidence：BEFORE/AFTER 两段的正控制都是 `updated T1` / exit=0 / `status: done`。
- [x] AC3 `--body-file` 二选一并钉死：实现它（读文件作正文），或**显式拒绝**（exit 1 + 说明）。⛔ 不得保持静默 no-op。—— 实现（读文件；`-` 读 stdin；与 `--body` 互斥；读不到文件 exit 1）。before marker-count=0 / after marker-count=1 见 Evidence。
- [x] AC4 机械守卫，不是逐 flag 手工表：未知 flag 的拒绝必须来自一份**每个 verb 的 flag 白名单**（或等价的 `parseFlags` 选项），并有一条测试断言「白名单外的 flag ⇒ 非 0」。贴 `grep` 证明白名单是数据驱动而非 if 链。—— `flags.ts` 新增可选 `allowedFlags`（Set 成员判定，返回 `unknownFlags`）；`quay-native.ts` 的 `TASK_VERB_FLAGS` Map 一行一个 verb。测试：`cli.test.mjs` block35 + `flags.test.mjs` 的 allowlist 臂（见 Evidence）。
- [x] AC5 回归：`bash scripts/test.sh --for-task gap-native-cli-task-edit-unknown-flag-silent-success` exit 0；并贴 `packages/quay/test/cli-edit-parity-conformance.test.mjs` 与 `packages/quay/test/cli-write-surface-parity.test.mjs` 的 pass 数。—— exit 0；`cli-write-surface-parity` 1/1 pass；`cli-edit-parity-conformance` skipped 1（ADR-019 文件内声明要 `QUAY_TEST_LIVE_GITHUB=1` 才对真实 GitHub 跑，与本改动无关）。
- [x] AC6 影响面：`parseFlags` 是**全 CLI 共用**的（`grep -rln "parseFlags" packages/quay/src/cli`），收紧要逐 verb 落地；贴出本轮实际收紧了哪些 verb、哪些留待后续（不得声称「全仓已收紧」而实际只改一个）。—— 见 Evidence「verb 覆盖面」：本轮收紧 native `task` 的 5 个 verb，其余如实列为后续。

## DoD

在一份真实的任务目录上，用同一条命令跑 before/after 两段输出：before = `updated T1` + exit 0 + `status:` 未变；after = 非 0 + 点名 `--statuz` + 文件字节未变（`sha256sum` 前后一致）。正控制（`--status`）同一轮贴出。fixture 单测只算必要不充分。

- [x] AC1–AC6 全绿并贴读数。
- [x] 未动 `task_write` 的 MCP 写面与 CAS 语义。—— `git diff --name-only develop...HEAD` 只有 flags.ts / quay-native.ts 两个源文件 + 两个测试文件；`store.ts` / `mcp-server` / `task-ops` 零改动（grep 结果 NONE）。
- [x] 白名单覆盖到的 verb 清单如实列出，未覆盖的显式标为后续。—— 见 ## Evidence「verb 覆盖面」。

## Evidence

### DoD before/after（同一逻辑 fixture，两个树；before 取主检出的改前源码）

fixture：`mktemp -d` + 手写 `tasks/T1.md`（status: todo），命令固定为 `task edit T1 --statuz done`。

```
===== BEFORE (/data/home/yale/work/quay = 改前源码) =====
updated T1
exit=0
status-line: status: todo
sha256 before=4ee1568a36d6955486141694a0e98e10f0a8aec06e9fc4828d56fb7db768ce5e
sha256 after =4ee1568a36d6955486141694a0e98e10f0a8aec06e9fc4828d56fb7db768ce5e
bytes: IDENTICAL
--- positive control: --status done ---
updated T1
exit=0
status-line: status: done

===== AFTER (task worktree = 改后源码) =====
quay-native task edit: unrecognized option: --statuz
Declared options for `task edit`: --actor-kind, --append-notes, --body, --body-file, --children, --correlation-id, --depends-on, --expect-status, --extra, --goal-ac, --json, --labels, --parent, --status, --title
Nothing was read or written (an unparsed option is a usage error, not a no-op).
exit=1
status-line: status: todo
sha256 before=4ee1568a36d6955486141694a0e98e10f0a8aec06e9fc4828d56fb7db768ce5e
sha256 after =4ee1568a36d6955486141694a0e98e10f0a8aec06e9fc4828d56fb7db768ce5e
bytes: IDENTICAL
--- positive control: --status done ---
updated T1
exit=0
status-line: status: done
```

### `--body-file` before/after（同一 fixture，文件里写 BODYFILE_MARKER）

```
===== BEFORE: --body-file =====     ===== AFTER: --body-file =====
updated T1                          updated T1
exit=0                              exit=0
marker-count=0                      marker-count=1
```

afTER 另有两个负臂：`--body` + `--body-file` 同时给 ⇒ exit 1；`--body-file` 指向不存在的文件 ⇒ exit 1（都不打印 `updated`）。

### 数据驱动的白名单（AC4 的 grep）

```
$ grep -n "TASK_VERB_FLAGS\|taskVerbAllowlist\|rejectUnknownTaskFlags" packages/quay-native/bin/quay-native.ts
51:const TASK_VERB_FLAGS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
64:function taskVerbAllowlist(sub: string | undefined): ReadonlySet<string> | null {
65:  return sub !== undefined && TASK_VERB_FLAGS.has(sub) ? TASK_VERB_FLAGS.get(sub)! : null;
69:function rejectUnknownTaskFlags(sub: string, unknownFlags: string[], allowed: ReadonlySet<string>): boolean {
482:    const allowlist = taskVerbAllowlist(sub);
486:    if (sub !== undefined && allowlist && rejectUnknownTaskFlags(sub, unknownFlags, allowlist)) {

$ grep -n "allowedFlags\|unknownFlags" packages/quay/src/cli/flags.ts
115: * `allowedFlags` makes that distinguishable: `unknownFlags` is non-empty and
123:  allowedFlags?: ReadonlySet<string>;
129:): { flags: CliFlags; positional: string[]; unknownFlags: string[] } {
133:  const unknownFlags: string[] = [];
139:      if (opts.allowedFlags && !opts.allowedFlags.has(key) && !seenUnknown.has(key)) {
141:        unknownFlags.push(key);
167:  return { flags, positional, unknownFlags };
```

判定是 `Set` 成员测试（一行一条数据），不是 `if (key === "--statuz")` 链；新增一个 flag = 改那一行数据。

### verb 覆盖面（AC6：本轮收紧 / 留待后续，如实）

本轮收紧（`TASK_VERB_FLAGS`，5 个 verb）：
- `task list` — `--status --label --json`
- `task get` — `--json`
- `task check` — `--json`
- `task create` — `--title --status --labels --parent --body --depends-on --goal-ac --json`
- `task edit` — `--title --status --labels --parent --body --body-file --children --extra --expect-status --depends-on --goal-ac --actor-kind --correlation-id --append-notes --json`

未覆盖，显式留待后续（同一静默吞没类，本轮**未**声称已修）：
- `quay-native adr <list|get|write|new|edit|accept|deprecate|reject|supersede>`
- `quay-native doc <list|get|write|new|edit|validate>`
- `quay-native init` — **不适用**：它早有 `KNOWN_INIT_FLAGS` 守卫（改前即拒绝未知 flag），不是遗留面。
- Core CLI 全部 `parseFlags` 调用点（`packages/quay/src/cli/{context,driver,gate,migrate,task-list,run,serve,manager,init}.ts`）—— 本轮**没有**改它们的解析行为（不传 `allowedFlags` ⇒ 仍宽松）。Core `task edit` 的既有地板（空 patch ⇒ exit 1）保持原样；Core 其余 verb 的未知 flag 仍未收敛，留待后续。

### 回归读数（AC5）

```
$ bash scripts/test.sh --for-task gap-native-cli-task-edit-unknown-flag-silent-success
EXIT=0
ℹ tests 77   ℹ pass 77   ℹ fail 0   ℹ skipped 0
All QN-033 bin/quay.js CLI dispatch tests passed.        # 旧式手搓 harness 的 173 条 PASS 行

$ node --test packages/quay/test/cli-write-surface-parity.test.mjs
ℹ tests 1    ℹ pass 1    ℹ fail 0    ℹ skipped 0

$ node --test packages/quay/test/cli-edit-parity-conformance.test.mjs
ℹ tests 1    ℹ pass 0    ℹ fail 0    ℹ skipped 1   # ADR-019 文件内 skip：需 QUAY_TEST_LIVE_GITHUB=1（本轮未开）

$ node --test packages/quay-native/test/*.test.mjs
ℹ tests 139  ℹ pass 139  ℹ fail 0
```

新测试（都在本任务 Touches 内）：
- `packages/quay/test/cli.test.mjs` block35：typo 单独 / typo 与合法 flag 并存 ⇒ 都 exit≠0 且文件字节一致；bare edit ⇒ exit≠0；正控制 `--status` / `--body-file` 真的写入；`--body`+`--body-file`、不可读文件 ⇒ exit≠0。
- `packages/quay/test/flags.test.mjs`：`parseFlags` 返回形状新增 `unknownFlags`（恒在，无 allowlist 时为 `[]`）+ allowlist 臂（declared 照常解析、undeclared 首见去重上报、不传选项保持宽松）。

### 本轮全量 suite 的两个「新增红」及其修复（同一个改动的连带面，不是新功能）

全量 suite 的 baseline A/B 曾把这两个测试文件报成 added（task-introduced-red）。两个都是
**本改动暴露出来的既有面**，修法都不是放宽判据：

1. `plugin/test/codex-stage1-adapter.test.mjs` B1 的 fixture 给 `task create` 传了
   `--extra '{"schema":"v1","dirStatus":"pending"}'` —— 一个 `task create` **从未声明**的选项
   （create 的 patch 里没有 `extra`；只有 `task edit` 处理它）。改动前它被静默吞掉、exit 0；
   本改动把它变成 usage error，于是这条 fixture 自己红了。该测试**没有任何断言读 `extra`**
   （`dirStatus` 只命中另一条测试的裸 task 文件），所以修法是**从 fixture 去掉这个未声明 flag**，
   而不是给 create 新开一个写面 —— 白名单表面（`TASK_VERB_FLAGS["create"]`）仍是上面 AC6 表里的 8 项。

2. `plugin/test/full-suite-runner-provider-home-isolation.test.mjs` AC5 的 sibling 命名空间用
   裸 `mkdir -p` 造（**无 owner** 的 `quay-run-*` 目录）⇒ 任何**并发** nested runner 的
   pre-suite sweep（`sweepRunNamespaces()` → `dirHasLiveOwner()`）都会把它当 orphan 残留删掉
   —— `fixture-vs-sweeper` 族竞态（该族已有 3 个成员用同一注解登记）。实测两臂（`node`
   直调 `sweepRunNamespaces()`）：
   ```
   裸 mkdir 的 /tmp/quay-run-probesib05      ⇒ swept: {"cleaned":1,...}  stillExists: false
   同目录里绑定 unix socket 的 ...probesib06  ⇒ swept: {"cleaned":0,"dirs":[]} stillExists: true
   ```
   修法 = 让 sibling 成为**活 owner**（`net.createServer().listen(<sibling>/sock)`），即 sweeper
   文档里「a live owner anywhere in the namespace → in-use, never clean」的那一类；因此 sibling 必须
   在本次 run **开始前**创建（本次 run 自己的 pre-suite sweep 同样会放行它）。修后隔离跑 5/5 绿，
   且该断言不再依赖「跑的时候没有别的 runner 启动」。

两个文件的 Touches 已如实声明（见下）。

## Touches

- tasks/gap-native-cli-task-edit-unknown-flag-silent-success.md
- packages/quay/src/cli/flags.ts
- plugin/test/codex-stage1-adapter.test.mjs
- plugin/test/full-suite-runner-provider-home-isolation.test.mjs
- packages/quay-native/bin/quay-native.ts
- packages/quay/test/cli.test.mjs
- packages/quay/test/flags.test.mjs

## Dark Axis

该轴仍暗,理由:本改动只在 CLI 解析层拒绝未知输入，不新增模块间依赖、不改并发/资源/生产默认，L_D/L_G 图与改前相同，故无可采的数值读数。

## Blocker

**2026-12-13T20:44:44.006Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: [green exit] the sibling run's namespace is untouched [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/codex-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：888ba0ef-c222-4726-a391-c177b335e5a3
