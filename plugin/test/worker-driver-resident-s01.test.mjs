// @test-group lowconc
// worker-driver-resident.test.mjs — resident driver loop (selector/heartbeat/liveness/wrapper) + continue/fan-in-merge mechanics. Split from gap-suite-file-split-two-longest.
// SPLIT from worker-driver-resident.test.mjs by gap-suite-split-15-over-30s-test-files — shard 1/8 (6 tests). Shared fixtures: ./helpers/worker-driver-resident-harness.mjs (single source).

import { test } from "node:test";
import { FAMILY_SRC, WAIT_BASE_MS, after, assert, counterNodeE, fs, makeGitRoot, parseSelectorOutput, path, resourceGateCheck, rmSafe, runSelectorWorker, shuffle, spawn, spawnResident, waitFor, writeTouchedTask } from "./helpers/worker-driver-resident-harness.mjs";

test("结构面（能取假）— after 钩子里的删除一律走 rmSafe（裸 fs.rmSync 抛错会跳过后续 drv.stop()）", () => {
  const HOOK = "t." + "after(";
  const RAW_RM = "fs." + "rmSync(";
  const src = FAMILY_SRC;
  const hooks = src.split(HOOK).slice(1);
  const offenders = [];
  hooks.forEach((h, i) => {
    const end = h.includes("\n  });") ? h.indexOf("\n  });") + 7 : h.indexOf("\n") + 1;
    const win = h.slice(0, end > 0 ? end : h.length);
    if (win.includes(RAW_RM)) offenders.push(`hook#${i + 1}`);
  });
  assert.ok(hooks.length >= 10, `解析到 ${hooks.length} 个 after 钩子 —— 少于 10 说明判据没看到它们（空转，⛔ 不是"都合格"）`);
  assert.deepEqual(offenders, [], `after 钩子仍用裸 fs.rmSync（改用 rmSafe）：${offenders.join(", ")}`);
});

// ── 阶段 4（AC129）常驻驱动 + 自主选任务：选择环 / selector worker / 判停 ─────────────────────────
// (counterNodeE shared helper lives in ./helpers/worker-driver-harness.mjs — used by this file AND
//  worker-driver-fan-in.test.mjs, so it cannot stay local to either.)


test("AC129 pure — parseSelectorOutput: valid pick, invalid-pick fallback, exit-0 empty fallback", () => {
  const candidates = ["gap-a", "gap-b"];
  const ok = parseSelectorOutput("gap-a because it blocks the suite\n", candidates, 0);
  assert.equal(ok.task, "gap-a");
  assert.equal(ok.reason, "because it blocks the suite");

  // invalid pick (task not in candidates) ⇒ fallback to the first candidate (exit 0: the model RAN).
  const bad = parseSelectorOutput("gap-zzz not-a-candidate", candidates, 0);
  assert.equal(bad.task, "gap-a");
  assert.match(bad.reason, /fallback to first shuffled candidate/);

  // empty output + exit 0 ⇒ the model ran but produced no usable line ⇒ fallback.
  const empty = parseSelectorOutput("", candidates, 0);
  assert.equal(empty.task, "gap-a");
  assert.match(empty.reason, /exit 0/);

  // non-zero exit is an INFRA failure (launcher/auth/rate-limit), ⛔ not "ran but did not pick" ⇒ null.
  assert.equal(parseSelectorOutput("", candidates, 1), null, "exit 1 ⇒ fail-closed (no dispatch)");

  // no candidates ⇒ null.
  assert.equal(parseSelectorOutput("gap-a x", [], 0), null);
});


// cross-project dogfood cpd-943549-1791888744490-fuepz9 (c3): 首行散文曾使解析器静默回退 candidates[0]。
test("cross-project dogfood c3 — parseSelectorOutput 逐行扫：散文首行不得吞掉后续行里的真实选择", () => {
  const candidates = ["gap-a", "gap-b"];
  // 实测形态：首行在评论 `orchestration/dispatch-preference.md` 是否存在，选择在第 2 行。
  const proseFirst =
    "No `orchestration/dispatch-preference.md` exists in this repo root (only the quay plugins).\n" +
    "gap-b because it unblocks the suite\n";
  const picked = parseSelectorOutput(proseFirst, candidates, 0);
  assert.equal(picked.task, "gap-b", "散文首行不得把选择吞成 candidates[0] 回退");
  assert.equal(picked.reason, "because it unblocks the suite");

  // ⛔ 负控制：一行都不以候选 id 开头时，仍必须 fail-closed 回退首个候选（不是「总能捞到一个」）。
  const noPick = parseSelectorOutput("I could not decide between\nany of the candidates.\n", candidates, 0);
  assert.equal(noPick.task, "gap-a");
  assert.match(noPick.reason, /fallback to first shuffled candidate/);

  // ⛔ 负控制：只在**首 token** 命中候选才算命中——「gap-zzz」这类别的 id 出现在前缀不得误配。
  const wrongId = parseSelectorOutput("gap-zzz then gap-b\n", candidates, 0);
  assert.equal(wrongId.task, "gap-a", "首 token 非候选 ⇒ 不得把行内出现的 gap-b 当作选择");
});


test("AC142 AC1 — selector spawn captures stderr; the fail-closed diagnostic carries it (spawn 失败不再零诊断)", async () => {
  const candidates = ["gap-a", "gap-b"];
  // parseSelectorOutput: stderr 可选传入；exit 0 的兜底 reason 带 stderr 截断。
  const bad = parseSelectorOutput("", candidates, 0, "AUTH-ERROR: no credentials");
  assert.equal(bad.task, "gap-a");
  assert.match(bad.reason, /stderr="AUTH-ERROR/);

  // runSelectorWorker: 真实 spawn 写 stderr + exit 非零 ⇒ infra 失败 ⇒ 不派发，但诊断出参带原文
  // （⛔ 不再 ignore；也 ⛔ 不再把它记在一个任务头上）。
  // 异步版（gap-worker-driver-async-selector-readypool AC1）：runSelectorWorker 已改 async。
  const failure = { detail: null };
  const r = await runSelectorWorker(
    candidates,
    ["node", "-e", "process.stderr.write('AUTH-ERROR: no credentials');process.exit(1)"],
    "/r",
    failure,
  );
  assert.equal(r, null, `non-zero selector exit must not dispatch: ${JSON.stringify(r)}`);
  assert.match(failure.detail ?? "", /exit 1/, `fail-closed detail carries the exit code: ${failure.detail}`);
  assert.match(failure.detail ?? "", /stderr="AUTH-ERROR/, `fail-closed detail carries stderr: ${failure.detail}`);
});


test("cross-project dogfood cpd-771863 c1 — null exit (spawn/timeout) fails closed, ⛔ no candidates[0] fallback", async () => {
  const candidates = ["gap-a", "gap-b"];
  // parseSelectorOutput: exitCode === null 是 selector 基建故障（spawn 失败/超时），不是「没选出来」。
  // 旧实现把它当「no valid pick」回退 candidates[0]，把基建故障静默退化成任意派发。现在必须 fail-closed。
  assert.equal(parseSelectorOutput("", candidates, null), null, "null exit + empty stdout ⇒ null (no dispatch)");
  // 负控制：即使 stdout 里恰好有个候选 id，null exit 仍不可信（进程没跑完/没起），不得采纳。
  assert.equal(
    parseSelectorOutput("gap-a because it looked done\n", candidates, null),
    null,
    "null exit + non-empty stdout ⇒ still null (partial output from a failed run is untrusted)",
  );
  // ⛔ 负控制（本修复的边界）：exit 0 + 无有效行 = selector 跑完但没选出 ⇒ 仍回退首个候选。
  // 非零 exit 的 fail-closed 由下面 cpd-2651095-…-31wtmx c1 的测试覆盖（本修复把它从回退翻成不派发）。
  const ran = parseSelectorOutput("", candidates, 0);
  assert.equal(ran.task, "gap-a");
  assert.match(ran.reason, /exit 0/);

  // runSelectorWorker: 真实 spawn 失败（binary 不存在）⇒ r.error ⇒ null exit ⇒ 返回 null（不派发）。
  const r = await runSelectorWorker(candidates, ["/nonexistent/selector-binary-xyz"], "/r");
  assert.equal(r, null, `selector infra failure must not dispatch: ${JSON.stringify(r)}`);
});


// cross-project dogfood cpd-2651095-1796421270119-31wtmx (c1): 非零 exit（127 launcher-not-found）曾回退
// candidates[0] 并派发任务，把 selector 的基建故障记在一个任务头上（生产样本 .quay/worker-outcome.jsonl：
// `selector worker returned no valid pick (exit 127, stderr="…/claude-fjdac: line 44: exec: claude: not found");
// fallback to first shuffled candidate`）。非零 exit 与 null exit 同判：stdout 不可信 ⇒ fail-closed 不派发。
test("cross-project dogfood cpd-2651095-…-31wtmx c1 — non-zero selector exit (127 launcher-not-found) fails closed, ⛔ no candidates[0] fallback", async () => {
  const candidates = ["gap-a", "gap-b"];
  const LAUNCHER_NOT_FOUND = "/home/yale/.local/bin/claude-fjdac: line 44: exec: claude: not found";
  // 实测形态：launcher 脚本存活但 exec 的 claude 不存在 ⇒ exit 127，stdout 空。
  assert.equal(
    parseSelectorOutput("", candidates, 127, LAUNCHER_NOT_FOUND),
    null,
    "exit 127 + empty stdout ⇒ null (no dispatch, no task charged)",
  );
  // 负控制：即使 stdout 里恰好有一行候选 id，异常退出仍不可信（与 null exit 同一判据）。
  assert.equal(
    parseSelectorOutput("gap-a because it looked done\n", candidates, 127, LAUNCHER_NOT_FOUND),
    null,
    "exit 127 + non-empty stdout ⇒ still null (output of an abnormally-exited run is untrusted)",
  );
  // 负控制（不过度收紧）：exit 0 且无有效行仍是「跑完但没选出」⇒ 保留回退契约。
  const ran = parseSelectorOutput("no preference\n", candidates, 0);
  assert.equal(ran.task, "gap-a");
  assert.match(ran.reason, /fallback to first shuffled candidate/);

  // 真子进程复现：bash 脚本 exec 一个不存在的二进制 ⇒ 127（与生产 launcher 同形），诊断出参带退出码+stderr。
  const failure = { detail: null };
  const r = await runSelectorWorker(
    candidates,
    ["bash", "-c", `echo '${LAUNCHER_NOT_FOUND}' >&2; exit 127`],
    "/r",
    failure,
  );
  assert.equal(r, null, `exit 127 must not dispatch: ${JSON.stringify(r)}`);
  assert.match(failure.detail ?? "", /exit 127/, `fail-closed detail carries exit 127: ${failure.detail}`);
  assert.match(failure.detail ?? "", /exec: claude: not found/, `fail-closed detail carries the launcher stderr: ${failure.detail}`);
});


test("AC129 pure — shuffle returns a permutation of its input", () => {
  const src = ["gap-a", "gap-b", "gap-c", "gap-d"];
  const got = shuffle(src);
  assert.equal(got.length, src.length);
  assert.deepEqual([...got].sort(), [...src].sort(), "shuffle preserves the multiset");
  assert.deepEqual(src, ["gap-a", "gap-b", "gap-c", "gap-d"], "shuffle does not mutate its input");
});


test("AC3 (gap-launch-script-worker-cap-broken) — resident loop never dispatches the Touches-overlapping pair concurrently", async (t) => {
  const root = makeGitRoot("ac3-integr");
  writeTouchedTask(root, "gap-a", "plugin/scripts/foo.ts");
  writeTouchedTask(root, "gap-b", "plugin/scripts/foo.ts"); // overlaps gap-a
  writeTouchedTask(root, "gap-c", "plugin/scripts/bar.ts"); // disjoint
  const rpcFile = path.join(root, "rpc.cnt");
  const selFile = path.join(root, "sel.cnt");
  const drv = spawnResident(root, [
    "--ready-pool-cmd", counterNodeE(rpcFile, "JSON.stringify({ready:n<=1?['gap-a','gap-b','gap-c']:[],pool:n<=1?3:0})"),
    "--selector-cmd", counterNodeE(selFile, "n===0?'gap-a\\x20first':n===1?'gap-b\\x20wants-b':'gap-a\\x20unused'"),
    "--resource-gate-cmd", "node -e process.exit(0)",
    "--worker-cmd-exact", "node -e process.exit(0)",
    "--concurrency", "3",
    "--interval", "20",
  ]);
  t.after(() => drv.stop());
  t.after(() => rmSafe(root));
  // 等待上限不再是裸字面量（⛔ 10000/15000/30000 那种「本机是空闲 16 核」的数字）：waitFor 的缺省
  // 网 = WAIT_BASE_MS × 本机当下的抢占因子（/proc/loadavg ÷ nproc，每次调用读一次）。实测本用例
  // 空载 1.5s，满载 suite 下曾 >5s 而超时（gap-worker-driver-resident-loop-intermittent-hang）。
  await waitFor(() => drv.events().filter((e) => e.event === "selector-picked").length >= 2);
  const picks = drv.events().filter((e) => e.event === "selector-picked");
  // gap-a picked first (touches foo.ts); while it is in-flight, gap-b (also foo.ts) must be filtered
  // out of the selector's candidate set — the selector asked for gap-b on its 2nd call but was only
  // offered the disjoint gap-c, so it fell back to gap-c. gap-b is never dispatched concurrently.
  assert.ok(!picks.some((p) => p.task === "gap-b"), "AC3: the overlapping gap-b is never dispatched (would collide with in-flight gap-a)");
  assert.deepEqual(picks.map((p) => p.task), ["gap-a", "gap-c"], "only the disjoint pair is dispatched");
  assert.match(picks[1].selector_reason, /fallback/, `the selector asked for gap-b but was only offered the disjoint gap-c: ${picks[1].selector_reason}`);
});


test("AC129 pure — resourceGateCheck: exit 0 ⇒ GO; exit 1 ⇒ WAIT (fail-closed)", () => {
  assert.equal(resourceGateCheck("/r", ["node", "-e", "process.exit(0)"]).go, true);
  const wait = resourceGateCheck("/r", ["node", "-e", "process.exit(1)"]);
  assert.equal(wait.go, false, "non-zero exit ⇒ WAIT");
  assert.match(wait.reason, /WAIT/);
  const missing = resourceGateCheck("/r", ["definitely-no-such-binary-xyz"]);
  assert.equal(missing.go, false, "spawn failure ⇒ fail-closed WAIT");
});
