---
id: gap-ac331-stale-plugin-link-criterion-reanchor
title: AC-331 判据的 .quay/plugin 符号链接子句已被 2026-10-25 人裁定反转：把判据重新锚定到 retire
  语义（全新安装后该路径必须不存在），并用实跑读数让 AC 重新为真
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-331
---
## Finding

2026-12-05 本轮的 AC-331 复验直接跑了判据原文（不是读旧账尾），失败点只有一个：`test -L "$T/.quay/plugin"` ⇒ `CAUSE=plugin-link-missing`。同一次运行的其余所有断言都通过（`.quay/config.yml`、`.quay/profiles.yml`、`.claude/launch.settings.json`、`.claude/settings.json`（含 `enabledPlugins`）、`.gitignore`、`tasks/`、`goals/`、`test_command` 检测、`repo_root`、`quay config validate`，且 `quay init --root <dir> --project p` 退出 0）。init 自己在 stdout 里写明：`project-plugin-link: absent — no .quay/plugin entry (init no longer creates it)`。

根因不是实现退化，而是判据过期。2026-10-25 人裁定（任务 `gap-quay-init-retire-project-plugin-link`，done）反转了这条保证：`quay init` **不再创建** `<ws>/.quay/plugin`，只删除遗留的符号链接（`retireProjectPluginLink`，`packages/quay/src/init/provider-maintenance.ts:215`；该函数没有 create 分支，那项任务的 DoD 明写「不保留创建链接分支的任何可达路径」）。AC-331 在 2026-10-07 的修复（任务 `gap-init-cli-lays-full-closed-set-and-detects-project-values-without-the-shell-script`，done）当时把「刷新 `.quay/plugin` 链接」写进判据是符合当时意图的；2026-10-25 的裁定之后，同一个子句变成断言一个仓库**故意不做**的行为，于是账尾每一轮都只能读到 fail。

因此本任务**不是**把链接造回来——那等于推翻 2026-10-25 的人裁定。要恢复的是判据与仓库现行意图的一致性：把链接子句改写为断言现行保证（全新安装后该路径必须不存在；遗留符号链接会被 retire），其余每个子句**逐字保留**，理由写进 AC 记录自身。

<!-- dedup-ref --> 去重：`grep -rln 'AC-331' tasks/` 只命中 4 个 done 任务（AC-329/330/332/333 的兄弟任务 + 上述 2026-10-07 完成的任务），无 todo/ready/needs-human 任务声称 AC-331；本任务不与它们合并（它们已落地，且本任务的操作对象是 AC 记录本身，不是 init 代码）。

逐字消费者预检（2026-12-05 立案时实测）：`grep -rln 'goals/AC-331\|AC-331-' packages/*/test plugin/test` 命中 0；13 处 `AC-331` 命中全是注释提及，没有任何测试逐字提取这条 criterion 去跑（`goal-criterion-text-is-a-full-shell-command` 那类载体不在这里）。所以改判据本身不会让 develop 套件变红。

## AC

- [x] AC1（判据等强度重锚）：`node packages/quay/bin/quay.js goal show AC-331 --json | jq -r .criterion` 的新文本保留原判据的**每一个**子句（闭集 5 文件 + `tasks/`/`goals/` 目录 + `.gitignore` 覆盖 `.quay` + `enabledPlugins` + `test_command` + `repo_root` + `quay config validate` + init 退出 0），仅把 `test -L "$T/.quay/plugin"` 子句替换为断言「全新安装后 `.quay/plugin` 不存在且不是符号链接」，并在 criterion 内以注释点名 2026-10-25 人裁定；贴改前/改后完整 criterion 与逐子句核对表。
- [x] AC2（expect 与判据一致）：`goal show AC-331 --json | jq -r .expect` 不再说「刷新 .quay/plugin 链接」，而是说「不创建 .quay/plugin（遗留符号链接会被删除）」；贴改前/改后全文。
- [x] AC3（理由落在 AC 记录自身，可审计）：AC 记录的 `origin` 追加一段重锚理由（引用 2026-10-25 人裁定与任务 `gap-quay-init-retire-project-plugin-link`），且 `goal show AC-331 --json | jq -r .origin` 能看到该文本；⛔ 不得只写在任务体里。
- [x] AC4（改后判据实跑为真）：把改后的 criterion 全文落到临时脚本，在一个只有 `package.json` 的空 git 仓库（`mktemp -d`）上从仓库根跑一次，退出 0；贴完整输出与 `echo $?`。
- [x] AC5（账尾翻绿）：`node packages/quay/bin/quay.js goal gate AC-331 --json` 在新判据上跑一次，随后 `goal show AC-331 --json | jq -r .evidence.verdict` 为 `pass` 且时间戳晚于本次改判据时刻；贴 gate 输出与 evidence 读数。
- [x] AC6（负控制，证明新子句能取假）：在 AC4 的临时仓库里手工 `ln -s /tmp "$T/.quay/plugin"` 后单独重跑新链接子句，必须**失败**而非通过；贴该失败输出。若符号链接存在时子句仍通过，说明新判据是空转的（硬规则 4c）。
- [x] AC7（兜底路径必须显式）：若 `quay goal write AC-331 --criterion …` 对 achieved AC 被机制拒绝（贴拒绝输出），则改为 `--status superseded` 并在 `--origin` 写明「AC-331 的整体保证仍是我方意图且为真，唯有 plugin-link 子句被 2026-10-25 人裁定反转；因记录不可改判据而整条 supersede 并引用本任务」，贴 `goal show` 最终 status。⛔ 不得静默二选一：必须贴实际走的是哪条路径。
- [x] AC8（改判据后的消费者复核）：重跑 `grep -rln 'goals/AC-331\|AC-331-' packages/*/test plugin/test` 并贴命中（立案实测 0）；若执行时非 0，逐条跑这些测试文件，贴改前/改后读数，出现新红就修或改判据而不是放着。

## DoD

真实落地：AC 记录本身被改（`goals/` 下的 AC-331 记录经 `quay goal write` 写入，不是只改任务体），改后的判据在一个全新临时仓库上实跑为真并被 `quay goal gate` 记入账尾（`evidence.verdict=pass`，时间戳晚于改判据时刻）。改判据必须是**等强度重锚**：原判据每个子句都在（逐条列出核对），被替换的子句从「链接必须存在」变成「链接必须不存在」，不是删掉检查；⛔ 任何子句被删除或弱化（例如去掉 `quay config validate`）都算未完成。理由必须写在 AC 记录自己的 `origin` 里，任何只读 goal 记录的人都能审计。⛔ 不得修改 `packages/quay/src/init/**` 把链接造回来——那是推翻 2026-10-25 人裁定。

## Touches

- `goals/AC-331-cli-单独就能完成全新安装的完整闭集写入与检测-无需-quay-init-sh.md`
- `tasks/gap-ac331-stale-plugin-link-criterion-reanchor.md`

## Evidence（2026-12-06 实跑；worker 会话，worktree `/data/home/yale/work/quay-worktrees/gap-ac331-stale-plugin-link-criterion-reanchor`）

### AC7 路径判定（先记实际走的路径）
`quay goal write AC-331 --criterion … --expect … --origin …` 在 status=achieved 的记录上**被机制接受**（exit 0，`goal show` 仍为 achieved），没有出现拒绝 ⇒ 走的是【直接改判据】路径，**未**走 `--status superseded` 兜底。产出提交：`df23ca04e goals: AC-331 field:criterion,expect,origin by cli:2789588`。

### AC1 改前 / 改后完整 criterion

改前（develop `c3fcdbd3d`，`goal show AC-331 --json | jq -r .criterion`）：

```sh
set -u
Q="node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts"
T=$(mktemp -d /tmp/ac331.XXXXXX); trap 'rm -rf "$T" "$T-wt"' EXIT
git init -q -b develop "$T" && git -C "$T" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init || { echo "CAUSE=fixture-git-init-failed — scratch repo could not be built" >&2; exit 1; }
printf '{"name":"p","version":"1.0.0","scripts":{"test":"node --test"}}\n' > "$T/package.json"
$Q init --root "$T" --project p > "$T/out" 2> "$T/err" || { echo "CAUSE=cli-fresh-init-failed — $(head -c 250 "$T/err" | tr '\n' ' ')" >&2; exit 1; }
for f in .quay/config.yml .quay/profiles.yml .claude/launch.settings.json .claude/settings.json .gitignore; do [ -f "$T/$f" ] || { echo "CAUSE=closed-set-file-missing-$f — the CLI alone must lay the whole closed set (no shell script needed)" >&2; exit 1; }; done
for d in tasks goals; do [ -d "$T/$d" ] || { echo "CAUSE=closed-set-dir-missing-$d — the CLI alone must create $d/" >&2; exit 1; }; done
grep -q '\.quay' "$T/.gitignore" || { echo "CAUSE=gitignore-lacks-quay-state — .gitignore must ignore the quay runtime state" >&2; exit 1; }
grep -q 'enabledPlugins' "$T/.claude/settings.json" || { echo "CAUSE=claude-settings-lack-enabledPlugins — .claude/settings.json must enable the plugin" >&2; exit 1; }
grep -qE 'test_command: .*test' "$T/.quay/config.yml" || { echo "CAUSE=test-command-not-detected — loop.test_command must be detected from package.json scripts.test" >&2; exit 1; }
grep -qE '^ +repo_root: ' "$T/.quay/config.yml" || { echo "CAUSE=repo-root-not-written — loop.repo_root must be written by the CLI" >&2; exit 1; }
$Q config validate --root "$T" > "$T/v" 2>&1 || { echo "CAUSE=fresh-cli-output-fails-validate — $(head -c 250 "$T/v" | tr '\n' ' ')" >&2; exit 1; }
test -L "$T/.quay/plugin" || { echo "CAUSE=plugin-link-missing — init must refresh the project .quay/plugin link" >&2; exit 1; }
exit 0
```

改后：

```sh
set -u
Q="node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts"
T=$(mktemp -d /tmp/ac331.XXXXXX); trap 'rm -rf "$T" "$T-wt"' EXIT
git init -q -b develop "$T" && git -C "$T" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init || { echo "CAUSE=fixture-git-init-failed — scratch repo could not be built" >&2; exit 1; }
printf '{"name":"p","version":"1.0.0","scripts":{"test":"node --test"}}\n' > "$T/package.json"
$Q init --root "$T" --project p > "$T/out" 2> "$T/err" || { echo "CAUSE=cli-fresh-init-failed — $(head -c 250 "$T/err" | tr '\n' ' ')" >&2; exit 1; }
for f in .quay/config.yml .quay/profiles.yml .claude/launch.settings.json .claude/settings.json .gitignore; do [ -f "$T/$f" ] || { echo "CAUSE=closed-set-file-missing-$f — the CLI alone must lay the whole closed set (no shell script needed)" >&2; exit 1; }; done
for d in tasks goals; do [ -d "$T/$d" ] || { echo "CAUSE=closed-set-dir-missing-$d — the CLI alone must create $d/" >&2; exit 1; }; done
grep -q '\.quay' "$T/.gitignore" || { echo "CAUSE=gitignore-lacks-quay-state — .gitignore must ignore the quay runtime state" >&2; exit 1; }
grep -q 'enabledPlugins' "$T/.claude/settings.json" || { echo "CAUSE=claude-settings-lack-enabledPlugins — .claude/settings.json must enable the plugin" >&2; exit 1; }
grep -qE 'test_command: .*test' "$T/.quay/config.yml" || { echo "CAUSE=test-command-not-detected — loop.test_command must be detected from package.json scripts.test" >&2; exit 1; }
grep -qE '^ +repo_root: ' "$T/.quay/config.yml" || { echo "CAUSE=repo-root-not-written — loop.repo_root must be written by the CLI" >&2; exit 1; }
$Q config validate --root "$T" > "$T/v" 2>&1 || { echo "CAUSE=fresh-cli-output-fails-validate — $(head -c 250 "$T/v" | tr '\n' ' ')" >&2; exit 1; }
# 2026-10-25 人裁定（任务 gap-quay-init-retire-project-plugin-link，done）：quay init 不再创建 <ws>/.quay/plugin，只删除遗留符号链接（retireProjectPluginLink，packages/quay/src/init/provider-maintenance.ts:215，无 create 分支）。因此本子句与旧判据反向：全新安装后该路径必须不存在、且不是符号链接。
if [ -e "$T/.quay/plugin" ] || [ -L "$T/.quay/plugin" ]; then echo "CAUSE=plugin-link-present — fresh init must NOT create .quay/plugin; the 2026-10-25 human ruling retired the project plugin link (legacy links are removed)" >&2; exit 1; fi
exit 0
```

逐子句核对（`difflib` 只报一处删除/两处新增，其余行逐字相同；before lines=15 → after lines=16）：

| # | 子句 | 改前 | 改后 |
|---|---|---|---|
| 1 | `set -u` | 有 | 逐字保留 |
| 2 | `Q="node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts"` | 有 | 逐字保留 |
| 3 | fixture `git init -q -b develop` + `CAUSE=fixture-git-init-failed` | 有 | 逐字保留 |
| 4 | `printf '{"name":"p",…}' > "$T/package.json"` | 有 | 逐字保留 |
| 5 | `$Q init --root "$T" --project p` 退出 0 + `CAUSE=cli-fresh-init-failed` | 有 | 逐字保留 |
| 6 | 闭集 5 文件（`.quay/config.yml`、`.quay/profiles.yml`、`.claude/launch.settings.json`、`.claude/settings.json`、`.gitignore`）+ `CAUSE=closed-set-file-missing-*` | 有 | 逐字保留 |
| 7 | `tasks/` 与 `goals/` 目录 + `CAUSE=closed-set-dir-missing-*` | 有 | 逐字保留 |
| 8 | `.gitignore` 覆盖 `.quay` + `CAUSE=gitignore-lacks-quay-state` | 有 | 逐字保留 |
| 9 | `enabledPlugins` + `CAUSE=claude-settings-lack-enabledPlugins` | 有 | 逐字保留 |
| 10 | `test_command` 检测 + `CAUSE=test-command-not-detected` | 有 | 逐字保留 |
| 11 | `repo_root` 写入 + `CAUSE=repo-root-not-written` | 有 | 逐字保留 |
| 12 | `$Q config validate --root "$T"` + `CAUSE=fresh-cli-output-fails-validate` | 有 | 逐字保留 |
| 13 | `.quay/plugin` 子句 | `test -L "$T/.quay/plugin"` ⇒ **必须存在**，否则 `CAUSE=plugin-link-missing` | **反向等强度**：`if [ -e "$T/.quay/plugin" ] \|\| [ -L "$T/.quay/plugin" ]; then … CAUSE=plugin-link-present … exit 1; fi` ⇒ **必须不存在且不是符号链接**；并在 criterion 内注释点名 2026-10-25 人裁定与 `retireProjectPluginLink` |
| 14 | `exit 0` | 有 | 逐字保留 |

无任何子句被删除或弱化：唯一变动的是第 13 条，语义从「链接必须存在」翻转为「链接必须不存在」，检查强度不变（见 AC6 负控制）。

### AC2 expect 改前 / 改后

改前：

```
在一个只有 package.json 的空 git 仓库里，`quay init --root <dir> --project p` 退出 0，写出 .quay/config.yml、profiles.yml、.claude/launch.settings.json、.claude/settings.json（含 enabledPlugins）、.gitignore（忽略 .quay 状态）、tasks/ 与 goals/，检测出 test_command 并写入 repo_root，刷新 .quay/plugin 链接，且 `quay config validate` 通过
```

改后（`goal show AC-331 --json | jq -r .expect` 实读）：

```
在一个只有 package.json 的空 git 仓库里，`quay init --root <dir> --project p` 退出 0，写出 .quay/config.yml、profiles.yml、.claude/launch.settings.json、.claude/settings.json（含 enabledPlugins）、.gitignore（忽略 .quay 状态）、tasks/ 与 goals/，检测出 test_command 并写入 repo_root，不创建 .quay/plugin（遗留符号链接会被删除），且 `quay config validate` 通过
```

### AC3 origin 追加（`goal show AC-331 --json | jq -r .origin` 可读）

改前 origin（318 字）保留在前；改后 origin 长度 813 字，追加段实读：

```
2026-12-06 重锚（任务 gap-ac331-stale-plugin-link-criterion-reanchor；依据人 2026-10-25 裁定、任务 gap-quay-init-retire-project-plugin-link，done）：`quay init` 不再创建 <ws>/.quay/plugin，只删除遗留符号链接（retireProjectPluginLink，packages/quay/src/init/provider-maintenance.ts:215，该函数无 create 分支）。2026-10-07 立案时「刷新 .quay/plugin 链接」符合当时意图，但裁定之后同一子句变成断言仓库故意不做的事，账尾每轮只能读到 fail（2026-12-05 复验：CAUSE=plugin-link-missing，其余子句全部通过）。因此该子句被等强度反向重锚为「全新安装后 .quay/plugin 必须不存在且不是符号链接」，其余每个子句逐字保留；⛔ 不修改 packages/quay/src/init/** 把链接造回来。
```

### AC4 改后判据实跑

```
=== AC4: re-anchored criterion, run from repo root (/data/home/yale/work/quay-worktrees/gap-ac331-stale-plugin-link-criterion-reanchor) ===
EXIT=0
```

同一 worktree 里对**改前**判据的复现（证明失败点唯一的仍是链接子句）：

```
CAUSE=plugin-link-missing — init must refresh the project .quay/plugin link
OLD_EXIT=1
```

### AC5 账尾翻绿

```
$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-331 --json
{
  "id": "AC-331",
  "verdict": "pass",
  "cause": null,
  "reason": "acceptance passed (exit 0)",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-06T13:37:11.353Z",
  "dryRun": false
}
GATE_EXIT=0
```

`goal show AC-331 --json | jq -r .evidence.verdict` ⇒ `pass`，`evidence.at=2026-12-06T13:37:11.353Z`；判据写入提交时刻 `updatedAt=2026-12-06T13:37:07.220Z` ⇒ **evidence 时间戳晚于改判据时刻**。
（evidence 由 `.quay/gate-events.jsonl` 派生；该运行时账本在 worktree 内、按设计 gitignored，记录本身（criterion/expect/origin）伴随提交 `df23ca04e` 落地。）

### AC6 负控制（新子句可被取假，硬规则 4c）

```
--- arm 1: after fresh init, .quay/plugin absent (clause must PASS) ---
ls: cannot access '/tmp/ac331-neg.Zc5LhC/.quay/plugin': No such file or directory
(path absent, as expected)
ARM1_EXIT=0
--- arm 2: after ln -s /tmp "$T/.quay/plugin" (clause must FAIL) ---
lrwxrwxrwx 1 yale yale 4 Dec  6 21:36 /tmp/ac331-neg.Zc5LhC/.quay/plugin -> /tmp
CAUSE=plugin-link-present — fresh init must NOT create .quay/plugin; the 2026-10-25 human ruling retired the project plugin link (legacy links are removed)
ARM2_EXIT=1
--- arm 3: regular file at .quay/plugin (clause must FAIL) ---
CAUSE=plugin-link-present — fresh init must NOT create .quay/plugin; the 2026-10-25 human ruling retired the project plugin link (legacy links are removed)
ARM3_EXIT=1
```

附加验证（expect 里「遗留符号链接会被删除」这句为真）：init 前预置 `.quay/plugin -> /tmp`，init 后该路径消失。

```
before init: lrwxrwxrwx …/.quay/plugin -> /tmp
after init: .quay/plugin absent (legacy symlink retired)
EXIT=0
```

### AC8 改判据后的消费者复核

```
$ grep -rln 'goals/AC-331\|AC-331-' packages/*/test plugin/test
grep_exit=1 (1 = zero matches)
```

与立案时实测（0）一致，无测试逐字消费该 criterion，无需跑/改任何测试。

### ADR-007 暗轴记录

该轴仍暗,理由:本任务只重锚 `goals/` 下的 AC-331 判据文本与任务记录，零代码改动、无模块新增或移动，L_D/L_G 的依赖结构本任务未触碰，无增量读数可测。