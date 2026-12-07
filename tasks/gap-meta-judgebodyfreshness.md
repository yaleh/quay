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
- [ ] `node --no-warnings --experimental-strip-types --input-type=module -e 'import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process"; import { analyzeTasks, appendPropagationRecord, fourArtifactBody, writeTask } from "./plugin/test/helpers/ready-pool-check-harness.mjs"; const root = fs.mkdtempSync(path.join(os.tmpdir(), "fresh-judge-")); const g = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); fs.mkdirSync(path.join(root, "tasks"), { recursive: true }); g("init", "-b", "develop", "-q", "."); g("config", "user.email", "t@t"); g("config", "user.name", "t"); writeTask(root, "gap-on-ref", { status: "todo", labels: ["gap"], body: fourArtifactBody() }); g("add", "."); g("commit", "-q", "-m", "seed"); g("checkout", "-q", "-b", "author"); writeTask(root, "gap-only-on-write-face", { status: "todo", labels: ["gap"], body: fourArtifactBody() }); writeTask(root, "gap-on-ref", { status: "todo", labels: ["gap"], body: fourArtifactBody() + "\n\nrevision two\n" }); g("add", "."); g("commit", "-q", "-m", "write face ahead"); for (const id of ["gap-only-on-write-face", "gap-on-ref"]) appendPropagationRecord(root, { ts: "2026-12-07T00:00:00.000Z", id, verb: "task_write", changeKind: "must-propagate", branchClass: "other", propagated: false }); const r = analyzeTasks({ tasksDir: path.join(root, "tasks"), root, cap: 3, floorMult: 1, taskReadRef: "develop" }); const disk = r.candidates.find((c) => c.id === "gap-only-on-write-face"); const ref = r.candidates.find((c) => c.id === "gap-on-ref"); fs.rmSync(root, { recursive: true, force: true }); if (!disk || !ref) { console.error("candidates missing: " + JSON.stringify(r.candidates.map((c) => c.id))); process.exit(1); } if (disk.bodyFreshness === "stale-suspected" || disk.bodyEvaluated === false) { console.error("a task the ref does not carry is judged stale although its body was read from the disk: " + JSON.stringify({ id: disk.id, freshness: disk.bodyFreshness, evaluated: disk.bodyEvaluated, reason: disk.bodyFreshnessReason })); process.exit(1); } if (ref.bodyFreshness !== "stale-suspected" || ref.bodyEvaluated !== false) { console.error("the guard was widened away: a task the ref DOES carry with the write face ahead is no longer stale-suspected: " + JSON.stringify({ id: ref.id, freshness: ref.bodyFreshness, evaluated: ref.bodyEvaluated })); process.exit(1); } console.log(JSON.stringify({ diskOnly: disk.bodyFreshness, onRef: ref.bodyFreshness }));'` ⇒ Both arms hold from the same production function: a task the ref does not carry is evaluated (not `stale-suspected`), while a task the ref DOES carry with the write face ahead still reads `stale-suspected` with `bodyEvaluated:false` — so the freeze has an escape without the guard losing its meaning.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/ready-pool-check.ts`
- `plugin/test/ready-pool-check-s21.test.mjs`
- `tasks/gap-meta-judgebodyfreshness.md`