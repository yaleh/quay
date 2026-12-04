---
id: gap-meta-p50secs
title: AC-947 判据按全历史中位数+600s 字面量判环活性 ⇒ 改用有界尾窗实测节奏
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-947 的 criterion 从 21295 条全历史记录取 p50（p50Secs=193）加 600s 字面量下限，与进行中长轮的载体年龄（该轮 ageSecs=698、drivers.goal.staleSecs=738）相比 ⇒ 把长而活的轮误判为驱动停摆，每轮都产生 achieved-but-failing；且它全量解析载体，违反 goal-round-carrier.ts 的有界尾读纪律。

本轮读数（drivers.goal.staleSecs）= `738`，采于 2026-12-04T18:04:47Z，由 meta-driver 机械采集。
涉及机制关键词：`p50Secs`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e '
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const root = process.cwd();
const raw = execSync("node --experimental-strip-types packages/quay/bin/quay.ts goal show AC-947 --root . --json", { encoding: "utf8" });
const rec = JSON.parse(raw.slice(raw.indexOf("{")));
const crit = rec.criterion;
if (typeof crit !== "string" || !crit.trim()) { console.error("AC-947 criterion missing"); process.exit(1); }
const cmd = crit.startsWith("node ") ? JSON.stringify(process.execPath) + crit.slice(4) : crit;
function mk(gapSecs, ageSecs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac947-"));
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  for (const d of ["packages", "plugin"]) { try { fs.symlinkSync(path.join(root, d), path.join(dir, d), "dir"); } catch {} }
  const now = Date.now();
  const out = [];
  let t = now - ageSecs * 1000 - 20 * gapSecs * 1000 - 200 * 60000;
  for (let i = 0; i < 200; i++) { out.push({ ts: new Date(t).toISOString() }); t += 60000; }
  for (let i = 0; i < 20; i++) { t += gapSecs * 1000; out.push({ ts: new Date(t).toISOString() }); }
  const nl = String.fromCharCode(10);
  fs.writeFileSync(path.join(dir, ".quay", "goal-round.jsonl"), out.map((r) => JSON.stringify(r)).join(nl) + nl);
  return dir;
}
function run(dir) {
  try { execSync(cmd, { cwd: dir, stdio: "pipe" }); return 0; }
  catch (e) { return typeof e.status === "number" ? e.status : -1; }
}
const a = run(mk(900, 1200));
const b = run(mk(900, 7200));
const c = run(mk(60, 3000));
if (a !== 0) { console.error("long-but-live round still judged a stall, exit " + a); process.exit(1); }
if (b === 0) { console.error("stalled driver no longer judged red"); process.exit(1); }
if (c === 0) { console.error("constant limit: a 50x-cadence gap judged healthy"); process.exit(1); }
console.log(JSON.stringify({ liveLongRound: a, stalled: b, cadenceRelative: c }));
'` ⇒ AC-947 的限界由【有界尾窗】的实测节奏推导：recent=900s/age=1200s 的长而活轮判绿；recent=900s/age=7200s 的真停摆判红；recent=60s/age=3000s 也判红（限界是节奏的函数，不是常量）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-947-goal-914-的机械环活性-goal-round-载体必须按实测节奏推进-驱动停摆不得以旧记录冒充.md`
- `tasks/gap-meta-p50secs.md`