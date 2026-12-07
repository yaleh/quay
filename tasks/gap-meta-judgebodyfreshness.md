---
id: gap-meta-judgebodyfreshness
title: promotion body-freshness judge marks every task that exists only on the
  write face as stale, so newly filed tasks (including the sync repair itself)
  can never be evaluated
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`analyzeTasks` passes the develop ref to `judgeBodyFreshness` for EVERY task, including ids the ref does not carry (whose body was therefore read from the disk); `commitsAheadOfRefForTask` then counts the very commit that added the file on the write face, so a brand-new task is judged `stale-suspected` → `bodyNotEvaluated` → the promotion driver refuses to evaluate or promote it. The write face stays ahead because doc→develop is refused on git C-quoted `goals/…` paths (already filed as `gap-meta-discardedtouchedpaths`, itself frozen at `todo` by this same defect) — a closed loop in which the fix for the freeze is frozen by the freeze.

本轮读数（divergences.AC-945.repeatCount）= `3`，采于 2026-12-06T23:55:40Z，由 meta-driver 机械采集。
涉及机制关键词：`judgeBodyFreshness`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --no-warnings --experimental-strip-types --input-type=module -e 'import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process"; import { analyzeTasks, appendPropagationRecord, fourArtifactBody, writeTask } from "./plugin/test/helpers/ready-pool-check-harness.mjs"; const root = fs.mkdtempSync(path.join(os.tmpdir(), "fresh-judge-")); const g = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); fs.mkdirSync(path.join(root, "tasks"), { recursive: true }); g("init", "-b", "develop", "-q", "."); g("config", "user.email", "t@t"); g("config", "user.name", "t"); writeTask(root, "gap-on-ref", { status: "todo", labels: ["gap"], body: fourArtifactBody() }); g("add", "."); g("commit", "-q", "-m", "seed"); g("checkout", "-q", "-b", "author"); writeTask(root, "gap-only-on-write-face", { status: "todo", labels: ["gap"], body: fourArtifactBody() }); writeTask(root, "gap-on-ref", { status: "todo", labels: ["gap"], body: fourArtifactBody() + "\n\nrevision two\n" }); g("add", "."); g("commit", "-q", "-m", "write face ahead"); for (const id of ["gap-only-on-write-face", "gap-on-ref"]) appendPropagationRecord(root, { ts: "2026-12-07T00:00:00.000Z", id, verb: "task_write", changeKind: "must-propagate", branchClass: "other", propagated: false }); const r = analyzeTasks({ tasksDir: path.join(root, "tasks"), root, cap: 3, floorMult: 1, taskReadRef: "develop" }); const disk = r.candidates.find((c) => c.id === "gap-only-on-write-face"); const ref = r.candidates.find((c) => c.id === "gap-on-ref"); fs.rmSync(root, { recursive: true, force: true }); if (!disk || !ref) { console.error("candidates missing: " + JSON.stringify(r.candidates.map((c) => c.id))); process.exit(1); } if (disk.bodyFreshness === "stale-suspected" || disk.bodyEvaluated === false) { console.error("a task the ref does not carry is judged stale although its body was read from the disk: " + JSON.stringify({ id: disk.id, freshness: disk.bodyFreshness, evaluated: disk.bodyEvaluated, reason: disk.bodyFreshnessReason })); process.exit(1); } if (ref.bodyFreshness !== "stale-suspected" || ref.bodyEvaluated !== false) { console.error("the guard was widened away: a task the ref DOES carry with the write face ahead is no longer stale-suspected: " + JSON.stringify({ id: ref.id, freshness: ref.bodyFreshness, evaluated: ref.bodyEvaluated })); process.exit(1); } console.log(JSON.stringify({ diskOnly: disk.bodyFreshness, onRef: ref.bodyFreshness }));'` ⇒ Both arms hold from the same production function: a task the ref does not carry is evaluated (not `stale-suspected`), while a task the ref DOES carry with the write face ahead still reads `stale-suspected` with `bodyEvaluated:false` — so the freeze has an escape without the guard losing its meaning.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## ADR-007 dark-axis record
该轴仍暗,理由:archguard 的 L_D/L_G 读数在本 worker 会话不可达（ToolSearch 取不到 schema），且本改动只在既有纯函数 `judgeBodyFreshness` 内换判据来源、未新增模块或 import，依赖结构面本身无可观测变化。

## Evidence（2026-12-07）
- 修复前（同一 AC 命令，未改动产品代码）：exit=1，`{"id":"gap-only-on-write-face","freshness":"stale-suspected","evaluated":false,"reason":"write-face-ahead-of-ref"}` —— 缺陷复现。
- 修复后：exit=0，stdout `{"diskOnly":"fresh","onRef":"stale-suspected"}`。
- 回归测试：`node --no-warnings --experimental-strip-types --test plugin/test/ready-pool-check-s21.test.mjs` ⇒ tests 9 / pass 9 / fail 0；新增用例同时钉住两臂与 `body-read-from-write-face` 原因。
- 负控制（突变）：把 `source === "disk"` 分支短路为 `false` 后重跑新用例 ⇒ 红（`actual: 'stale-suspected'`）；恢复后绿 —— 判据能取假。
- 机制改动落点：`plugin/scripts/ready-pool-check.ts` 的 `judgeBodyFreshness`（新增 `bodySource` 入参 + `bodySourceAtRef` 直测量），`analyzeTasks` 把批量 ref 读已得的直接事实传入；无并行机制。

## Touches
- `plugin/scripts/ready-pool-check.ts`
- `plugin/test/ready-pool-check-s21.test.mjs`
- `tasks/gap-meta-judgebodyfreshness.md`