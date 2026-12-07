---
id: gap-meta-discardedtouchedpaths
title: author↔develop take-develop 的可弃性判定被 git C-quote 击穿：goals/ 非 ASCII 路径读成非
  doc ⇒ 同步永久拒绝
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
driver-filters.ts 的 discardedTouchedPaths 用未加 `-c core.quotepath=false` 的 `git log --pretty=format: --name-only develop..HEAD`；develop..HEAD 里唯一一条 goals/AC-950 中文名以 C-quoted 形态返回（前导 `"` + `\346…`），isDiscardableSurfacePath 遂判它非 doc 路径 ⇒ discardedCommitsAreDisposable 返回 non-doc-paths ⇒ take-develop 每 tick 拒绝（实测主检出上该函数输出 offendingPaths=["goals/AC-950-\346…md"]）。同根因已在 anti-drift-touches-check.ts / dev-stats-collect.ts / direct-to-develop-bypass-check.ts 修过（gap-ff-merge-quotepath-breaks-inert-retry），driver-filters.ts 漏网——按硬规则 5b 把同文件的 lsTreeDir / parsePorcelain 一并扫一遍。

本轮读数（syncHealth.lastDocToDevelop）= `"refused"`，采于 2026-12-06T22:48:17Z，由 meta-driver 机械采集。
涉及机制关键词：`discardedTouchedPaths`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --no-warnings --experimental-strip-types --input-type=module -e "import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { discardedCommitsAreDisposable } from './plugin/scripts/driver-filters.ts'; const fixture = (rel) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'qds-')); const g = (...a) => execFileSync('git', ['-C', d, ...a], { stdio: ['ignore', 'pipe', 'pipe'] }); g('init', '-q', '-b', 'develop'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); fs.mkdirSync(path.join(d, 'tasks')); fs.writeFileSync(path.join(d, 'tasks', 'base.md'), 'x'); g('add', '-A'); g('commit', '-qm', 'base'); g('checkout', '-qb', 'author'); const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); g('add', '-A'); g('commit', '-qm', 'author-only'); g('checkout', '-q', 'develop'); fs.writeFileSync(path.join(d, 'tasks', 'dev.md'), 'y'); g('add', '-A'); g('commit', '-qm', 'dev'); g('checkout', '-q', 'author'); return d; }; const doc = discardedCommitsAreDisposable(fixture('goals/AC-950-中文目标.md')); const code = discardedCommitsAreDisposable(fixture('packages/quay/src/x.ts')); if (!doc.disposable) { console.error('non-ASCII goals path still refused: ' + JSON.stringify(doc)); process.exit(1); } if (code.disposable || code.reason !== 'non-doc-paths') { console.error('code path no longer blocks take-develop: ' + JSON.stringify(code)); process.exit(1); } console.log(JSON.stringify({ doc: doc.reason, code: code.reason }));"` ⇒ 非 ASCII 文件名的 goals/ 提交被判可弃（disposable:true，正是 DOC_SURFACES 的既有设计），而 packages/ 代码提交仍判 non-doc-paths（守卫不被放宽）——两臂都来自同一个生产纯函数。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

- AC 原命令实跑（cwd = 任务 worktree 根）：`{"doc":"disposable","code":"non-doc-paths"}`，EXIT=0。
- 全文件回归：`node --experimental-strip-types --test plugin/test/driver-filters.test.mjs` ⇒ tests 98 / pass 98 / fail 0。
- 取假（DoD 第二条）：把 4 处 `-c core.quotepath=false` 一次性删掉后重跑新增 5 例 ⇒ 4 臂变红、负臂（packages/ 仍 non-doc-paths）保持绿；恢复后 5/5 绿。⇒ 判据不是回声。
- 硬规则 5b 的兄弟扫描（实测 log / ls-tree / status 三个子命令都 C-quote，故同改 4 处调用点）：
  - `discardedTouchedPaths`（log --name-only）—— 本任务报出的那一处（可弃性误判 ⇒ 同步永久拒绝）。
  - `lsTreeDir`（ls-tree --name-only）—— tasks/*.md 计数与实际路径比对；非 ASCII 任务文件名被 `.endsWith(".md")` 漏数。
  - `workingTreeDirtiness`（status --porcelain）—— 脏态读数会写进拒绝事件、并与树内路径比对。
  - `listTaskFiles`（ls-tree tasks/）—— 非 ASCII 任务文件从不进 `collectStatusAlignments`，merge -X theirs 后状态被静默盖掉（新例 sibling③ 覆盖）。
- scoped gate：`bash scripts/test.sh --for-task gap-meta-discardedtouchedpaths --allow-thin` ⇒ EXIT=0（静态检查全 PASS，含 import-graph / test-isolation / no-checked-in-tree-writes）。
- ADR-007 暗轴：本次改动只增 git 参数，无 import 边变化；依赖结构轴读数来自本次 scoped gate：
  - L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0（kernelChecked=true, violations=0）
- 生产验证边界：`syncHealth.lastDocToDevelop` 从 `"refused"` 回到 `"synced"` 需在【主检出的真实下一 tick】上读——worker worktree 内无法产出（不手改读数、不伪造事件）。

## Touches
- `plugin/scripts/driver-filters.ts`
- `plugin/test/driver-filters.test.mjs`
- `tasks/gap-meta-discardedtouchedpaths.md`