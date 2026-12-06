// One-shot AC8 reference sweep. Operates ONLY inside this worktree (hard rule: never write the
// shared develop checkout from a worker). Every replacement removes a LIVE pointer to the deleted
// monolithic path while keeping the factual reference ("the goal-driver shards / shard 19").
import fs from "node:fs";
import path from "node:path";

const root = process.argv[2];
if (!root) throw new Error("usage: ac8-live-ref-sweep.mjs <worktree-root>");

const edits = {
  "packages/quay/src/cli/driver.ts": [
    ["保持既有 import 位点（goal-driver.test.mjs AC6）不变。", "保持既有 import 位点（goal-driver 分片的 AC6 断言）不变。"],
  ],
  "packages/quay/src/driver-vocab.ts": [
    ["// goal-driver.test.mjs 断言两者集合相等（gap-goal-driver-mechanical-ring AC6）", "// goal-driver 分片断言两者集合相等（gap-goal-driver-mechanical-ring AC6）"],
  ],
  "plugin/scripts/driver-runtime.ts": [
    ["（goal-driver.test.mjs 的 `scriptRoot 不存在 ⇒ unreadable` 负控制正是钉这条契约）", "（goal-driver 分片的 `scriptRoot 不存在 ⇒ unreadable` 负控制正是钉这条契约）"],
  ],
  "plugin/scripts/meta-driver.ts": [
    ["（goal-driver.test.mjs 的 AC-242 successor /", "（goal-driver 分片的 AC-242 successor /"],
  ],
  "packages/quay/test/goal-request.test.mjs": [
    ["(plugin/test/goal-driver.test.mjs, runGoalRequestPass)", "(plugin/test/goal-driver-s19.test.mjs, runGoalRequestPass)"],
  ],
  "plugin/test/goal-sufficiency-gate.test.mjs": [
    ["复用 goal-driver.test.mjs 的 temp-root 缝", "复用 goal-driver 分片的 temp-root 缝"],
  ],
  "plugin/test/goal-sufficiency-not-evaluated.test.mjs": [
    ["复用 goal-driver.test.mjs 的 temp-root 缝", "复用 goal-driver 分片的 temp-root 缝"],
  ],
  "plugin/test/goal-sufficiency-semantic-covered.test.mjs": [
    ["复用 goal-driver.test.mjs 的 temp-root 缝", "复用 goal-driver 分片的 temp-root 缝"],
  ],
  "plugin/test/packaging-hygiene-check.test.mjs": [
    ["// WAIT（非 0 退出）——同 goal-driver.test.mjs 的负控制", "// WAIT（非 0 退出）——同 goal-driver 分片的负控制"],
    ["// 同族 goal-driver.test.mjs 的资源门负控制", "// 同族 goal-driver 分片的资源门负控制"],
  ],
};

let total = 0;
for (const [rel, pairs] of Object.entries(edits)) {
  const abs = path.join(root, rel);
  let src = fs.readFileSync(abs, "utf8");
  for (const [from, to] of pairs) {
    const n = src.split(from).length - 1;
    if (n !== 1) throw new Error(`${rel}: expected exactly 1 occurrence of ${JSON.stringify(from)}, found ${n}`);
    src = src.replace(from, to);
    total++;
  }
  fs.writeFileSync(abs, src, "utf8");
  console.log(`rewrote ${rel} (${pairs.length} reference(s))`);
}
console.log(`total replacements: ${total}`);
