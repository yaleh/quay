// @test-group lowconc
// worker-driver-resident.test.mjs — resident driver loop (selector/heartbeat/liveness/wrapper) + continue/fan-in-merge mechanics. Split from gap-suite-file-split-two-longest.
// SPLIT from worker-driver-resident.test.mjs by gap-suite-split-15-over-30s-test-files — shard 1/8 (6 tests). Shared fixtures: ./helpers/worker-driver-resident-harness.mjs (single source).

import { test } from "node:test";
import { FAMILY_SRC, WAIT_BASE_MS, after, assert, counterNodeE, fs, makeGitRoot, makeRoot, parseSelectorOutput, path, readOutcomeLines, readRoundLines, resourceGateCheck, rmSafe, runSelectorWorker, shuffle, spawn, spawnResident, waitFor, writeTaskFile, writeTouchedTask } from "./helpers/worker-driver-resident-harness.mjs";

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


test("AC129 pure — parseSelectorOutput 三态：valid pick / exit-0 no-pick（⛔ 不派发）/ infra（⛔ 不派发）", () => {
  const candidates = ["gap-a", "gap-b"];
  const ok = parseSelectorOutput("gap-a because it blocks the suite\n", candidates, 0);
  assert.equal(ok.kind, "picked");
  assert.equal(ok.task, "gap-a");
  assert.equal(ok.reason, "because it blocks the suite");

  // exit 0 + 选择不在候选集 ⇒ no-valid-pick：⛔ 不再回退 candidates[0]（cpd-3599515-…-fn2xur c3）。
  const bad = parseSelectorOutput("gap-zzz not-a-candidate", candidates, 0);
  assert.equal(bad.kind, "no-valid-pick");
  assert.match(bad.detail, /exit 0/);
  assert.match(bad.detail, /got "gap-zzz/);

  // empty output + exit 0 ⇒ 模型跑了但没交出可用行 ⇒ no-valid-pick（同样是「不派发」，⛔ 不是派 candidate）。
  const empty = parseSelectorOutput("", candidates, 0);
  assert.equal(empty.kind, "no-valid-pick");
  assert.match(empty.detail, /exit 0/);

  // non-zero exit 是 INFRA 失败（launcher/auth/rate-limit），⛔ 与「跑完但没选」同形。
  const infra = parseSelectorOutput("", candidates, 1);
  assert.equal(infra.kind, "infra-failure");
  assert.match(infra.detail, /exit 1/);

  // no candidates ⇒ 不派发（没有候选可选）。
  assert.equal(parseSelectorOutput("gap-a x", [], 0).kind, "no-valid-pick");
});


// cross-project dogfood cpd-943549-1791888744490-fuepz9 (c3): 首行散文曾使解析器静默回退 candidates[0]。
test("cross-project dogfood c3 — parseSelectorOutput 逐行扫：散文首行不得吞掉后续行里的真实选择", () => {
  const candidates = ["gap-a", "gap-b"];
  // 实测形态：首行在评论 `orchestration/dispatch-preference.md` 是否存在，选择在第 2 行。
  const proseFirst =
    "No `orchestration/dispatch-preference.md` exists in this repo root (only the quay plugins).\n" +
    "gap-b because it unblocks the suite\n";
  const picked = parseSelectorOutput(proseFirst, candidates, 0);
  assert.equal(picked.kind, "picked");
  assert.equal(picked.task, "gap-b", "散文首行不得把选择吞成 candidates[0] 回退");
  assert.equal(picked.reason, "because it unblocks the suite");

  // ⛔ 负控制：一行都不以候选 id 开头 ⇒ no-valid-pick（⛔ 不是「总能捞到一个」）。
  const noPick = parseSelectorOutput("I could not decide between\nany of the candidates.\n", candidates, 0);
  assert.equal(noPick.kind, "no-valid-pick");
  assert.match(noPick.detail, /got "I could not decide between"/);

  // ⛔ 负控制：只在**首 token** 命中候选才算命中——「gap-zzz」这类别的 id 出现在前缀不得误配
  // （也不得因行内恰好出现 gap-b 就当作选择 ⇒ no-valid-pick）。
  const wrongId = parseSelectorOutput("gap-zzz then gap-b\n", candidates, 0);
  assert.equal(wrongId.kind, "no-valid-pick", "首 token 非候选 ⇒ 不得把行内出现的 gap-b 当作选择");
});


test("AC142 AC1 — selector spawn captures stderr; the fail-closed diagnostic carries it (spawn 失败不再零诊断)", async () => {
  const candidates = ["gap-a", "gap-b"];
  // parseSelectorOutput: stderr 可选传入；no-valid-pick 的诊断原文带 stderr 截断。
  const bad = parseSelectorOutput("", candidates, 0, "AUTH-ERROR: no credentials");
  assert.equal(bad.kind, "no-valid-pick");
  assert.match(bad.detail, /stderr="AUTH-ERROR/);

  // runSelectorWorker: 真实 spawn 写 stderr + exit 非零 ⇒ infra 失败 ⇒ 不派发，但诊断出参带原文
  // （⛔ 不再 ignore；也 ⛔ 不再把它记在一个任务头上）。
  // 异步版（gap-worker-driver-async-selector-readypool AC1）：runSelectorWorker 已改 async。
  const failure = { detail: null, cause: null };
  const r = await runSelectorWorker(
    candidates,
    ["node", "-e", "process.stderr.write('AUTH-ERROR: no credentials');process.exit(1)"],
    "/r",
    failure,
  );
  assert.equal(r, null, `non-zero selector exit must not dispatch: ${JSON.stringify(r)}`);
  assert.equal(failure.cause, "infra-failure", "成因与 exit-0 的 no-valid-pick 分形");
  assert.match(failure.detail ?? "", /exit 1/, `fail-closed detail carries the exit code: ${failure.detail}`);
  assert.match(failure.detail ?? "", /stderr="AUTH-ERROR/, `fail-closed detail carries stderr: ${failure.detail}`);
});


test("cross-project dogfood cpd-771863 c1 — null exit (spawn/timeout) fails closed, ⛔ no candidates[0] fallback", async () => {
  const candidates = ["gap-a", "gap-b"];
  // parseSelectorOutput: exitCode === null 是 selector 基建故障（spawn 失败/超时），不是「没选出来」。
  // 旧实现把它当「no valid pick」回退 candidates[0]，把基建故障静默退化成任意派发。现在必须 fail-closed。
  const nullExit = parseSelectorOutput("", candidates, null);
  assert.equal(nullExit.kind, "infra-failure", "null exit + empty stdout ⇒ infra-failure (no dispatch)");
  // 负控制：即使 stdout 里恰好有个候选 id，null exit 仍不可信（进程没跑完/没起），不得采纳。
  assert.equal(
    parseSelectorOutput("gap-a because it looked done\n", candidates, null).kind,
    "infra-failure",
    "null exit + non-empty stdout ⇒ still infra-failure (partial output from a failed run is untrusted)",
  );
  // ⛔ 边界（硬规则 3b）：exit 0 + 无有效行是**另一个**成因 —— no-valid-pick，同样不派发，但记录分形。
  const ran = parseSelectorOutput("", candidates, 0);
  assert.equal(ran.kind, "no-valid-pick");
  assert.match(ran.detail, /exit 0/);

  // runSelectorWorker: 真实 spawn 失败（binary 不存在）⇒ r.error ⇒ null exit ⇒ 返回 null（不派发）。
  const failure = { detail: null, cause: null };
  const r = await runSelectorWorker(candidates, ["/nonexistent/selector-binary-xyz"], "/r", failure);
  assert.equal(r, null, `selector infra failure must not dispatch: ${JSON.stringify(r)}`);
  assert.equal(failure.cause, "infra-failure");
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
    parseSelectorOutput("", candidates, 127, LAUNCHER_NOT_FOUND).kind,
    "infra-failure",
    "exit 127 + empty stdout ⇒ infra-failure (no dispatch, no task charged)",
  );
  // 负控制：即使 stdout 里恰好有一行候选 id，异常退出仍不可信（与 null exit 同一判据）。
  assert.equal(
    parseSelectorOutput("gap-a because it looked done\n", candidates, 127, LAUNCHER_NOT_FOUND).kind,
    "infra-failure",
    "exit 127 + non-empty stdout ⇒ still infra-failure (output of an abnormally-exited run is untrusted)",
  );
  // 分形（硬规则 3b）：exit 0 且无有效行是 no-valid-pick —— 同样不派发，但**成因可与 infra 区分**。
  const ran = parseSelectorOutput("no preference\n", candidates, 0);
  assert.equal(ran.kind, "no-valid-pick");

  // 真子进程复现：bash 脚本 exec 一个不存在的二进制 ⇒ 127（与生产 launcher 同形），诊断出参带退出码+stderr。
  const failure = { detail: null, cause: null };
  const r = await runSelectorWorker(
    candidates,
    ["bash", "-c", `echo '${LAUNCHER_NOT_FOUND}' >&2; exit 127`],
    "/r",
    failure,
  );
  assert.equal(r, null, `exit 127 must not dispatch: ${JSON.stringify(r)}`);
  assert.equal(failure.cause, "infra-failure");
  assert.match(failure.detail ?? "", /exit 127/, `fail-closed detail carries exit 127: ${failure.detail}`);
  assert.match(failure.detail ?? "", /exec: claude: not found/, `fail-closed detail carries the launcher stderr: ${failure.detail}`);
});


// cross-project dogfood cpd-3599515-1796652437065-fn2xur (c3): 生产载体的形态是 **exit 0** 的
// `no valid pick`——模型跑完了（通常写了一行散文或直接说「无法选择」），没有任何一行按
// `<task-id> <reason>` 契约命中候选。旧实现仍回退 candidates[0]（**打散后**的首个，与模型的选择无关）
// ⇒ 一个**任意任务**被记上一整轮真实 worker 开销。本臂同时覆盖纯解析层与真常驻驱动环。
test("cross-project dogfood cpd-3599515-…-fn2xur c3 — exit-0 no-valid-pick 不回退 candidates[0]：解析层分形 + 真驱动不派发", async (t) => {
  const candidates = ["gap-a", "gap-b"];
  // 纯解析层：生产实测的首行散文形态（2026-12-07 gap-ac270-… worker-outcome 记录里的 got 原文）。
  const proseOnly = parseSelectorOutput(
    "I'll read the dispatch preference file and the candidate task, then decide.\n",
    candidates,
    0,
  );
  assert.equal(proseOnly.kind, "no-valid-pick", "散文没有任何一行以候选 id 开头 ⇒ 不得被当成一次派发");
  assert.match(proseOnly.detail, /I'll read the dispatch preference file/);
  // ⛔ 该结果里**没有 task 字段**：结构上不可能把 candidates[0] 交出去（不是「靠上游不读」）。
  assert.equal("task" in proseOnly, false, "no-valid-pick 不得携带任何 task（⛔ 不是 candidates[0] 的别名）");

  // 真子进程（exit 0，散文输出）⇒ runSelectorWorker 返回 null + 成因 no-valid-pick（与 infra 分形）。
  const failure = { detail: null, cause: null };
  const noPick = await runSelectorWorker(
    candidates,
    ["node", "-e", "console.log('I\\x20will\\x20read\\x20the\\x20dispatch\\x20preference\\x20file\\x20and\\x20decide.')"],
    "/r",
    failure,
  );
  assert.equal(noPick, null, `exit-0 no-valid-pick must not dispatch: ${JSON.stringify(noPick)}`);
  assert.equal(failure.cause, "no-valid-pick");
  assert.match(failure.detail ?? "", /exit 0/);
  assert.match(failure.detail ?? "", /I will read the dispatch preference file/, "诊断带 stdout 首行原文（⛔ 不静默）");

  // 负控制（不过度收紧）：同一 argv 形状下，真正按一行契约给出择选的仍派发。
  const failure2 = { detail: null, cause: null };
  const picked = await runSelectorWorker(
    candidates,
    ["node", "-e", "console.log('gap-b\\x20unblocks\\x20the\\x20suite')"],
    "/r",
    failure2,
  );
  assert.deepEqual(picked, { task: "gap-b", reason: "unblocks the suite" }, "有效择选照常派发（⛔ 不是一律不派）");
  assert.equal(failure2.cause, null, "选中时 cause=null（没有失败）");

  // 真常驻驱动环：selector exit 0 + 散文 ⇒ 本轮 WAIT，零 worker spawn、零 outcome（没有任何任务被记账）。
  const root = makeGitRoot("selector-no-valid-pick");
  writeTaskFile(root, "gap-a", "ready");
  writeTaskFile(root, "gap-b", "ready");
  const drv = spawnResident(root, [
    "--ready-pool-cmd", "node -e console.log(JSON.stringify({ready:['gap-a','gap-b'],pool:2}))",
    "--selector-cmd", "node -e console.log('I\\x20will\\x20read\\x20the\\x20dispatch\\x20preference\\x20file')",
    "--resource-gate-cmd", "node -e process.exit(0)",
    "--worker-cmd-exact", "node -e console.log('must-not-run')",
    "--interval", "20",
  ]);
  t.after(() => drv.stop());
  t.after(() => rmSafe(root));
  await waitFor(() => readRoundLines(root).some((r) => String(r.stop_reason ?? "").startsWith("selector-no-valid-pick")));
  const wait = readRoundLines(root).find((r) => String(r.stop_reason ?? "").startsWith("selector-no-valid-pick"));
  assert.ok(wait, `轮记录带 no-valid-pick 成因（⛔ 不静默）：${JSON.stringify(readRoundLines(root).map((r) => r.stop_reason))}`);
  assert.match(String(wait.stop_reason), /selector worker exited 0/);
  assert.match(String(wait.stop_reason), /dispatch preference file/, "轮记录带 stdout 首行原文");
  assert.equal(drv.events().some((e) => e.event === "worker-spawned"), false, "⛔ 没有 worker 被 spawn（不回退 candidates[0]）");
  assert.equal(readOutcomeLines(root).length, 0, "零 outcome 记录：任何任务都没有被记上一轮开销");
  // 与「真池空」分形（硬规则 3b）：不得把 selector 判不出选择报告成 pool-empty。
  assert.equal(
    readRoundLines(root).some((r) => String(r.stop_reason ?? "").includes("pool-empty")),
    false,
    "selector 判不出选择 ⛔ 不当空池报告",
  );
  assert.equal(drv.child.exitCode, null, "no-valid-pick 是瞬时 WAIT（下一轮重试 selector），⛔ 不是永久停机");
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
    "--ready-pool-cmd", counterNodeE(rpcFile, "JSON.stringify({ready:n<=9?['gap-a','gap-b','gap-c']:[],pool:n<=9?3:0})"),
    // 第 1 次选 gap-a；第 2 次**故意要 gap-b**（与在飞的 gap-a 同 Touches，必须被过滤）；之后选 disjoint 的 gap-c。
    // ⛔ 第 2 次不再有任何「回退到 candidates[0]」可依赖（cpd-3599515-…-fn2xur c3）——它必须是一次
    //    **不派发的 WAIT**，而不是被静默换成 gap-c。
    "--selector-cmd", counterNodeE(selFile, "n===0?'gap-a\\x20first':n===1?'gap-b\\x20wants-b':'gap-c\\x20disjoint'"),
    "--resource-gate-cmd", "node -e process.exit(0)",
    // worker 活 1.5s：保证第 2 次选择时 gap-a 仍在飞（旧版用 process.exit(0) 靠竞态碰巧成立）。
    "--worker-cmd-exact", "node -e setTimeout(()=>{},1500)",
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
  // out of the selector's candidate set. The selector asks for gap-b on its 2nd call ⇒ 不在候选集 ⇒
  // **不派发**（no-valid-pick WAIT 轮），而不是被回退成 gap-c；第 3 次选择才显式选 disjoint 的 gap-c。
  assert.ok(!picks.some((p) => p.task === "gap-b"), "AC3: the overlapping gap-b is never dispatched (would collide with in-flight gap-a)");
  assert.deepEqual(picks.slice(0, 2).map((p) => p.task), ["gap-a", "gap-c"], "only the disjoint pair is dispatched");
  // 被过滤的那次请求**留下了可核的痕迹**：轮记录写明 selector 要的是 gap-b、且本轮不派发。
  await waitFor(() =>
    readRoundLines(root).some((r) =>
      String(r.stop_reason ?? "").startsWith("selector-no-valid-pick") && String(r.stop_reason).includes('got "gap-b wants-b"')));
  const filteredRound = readRoundLines(root).find((r) => String(r.stop_reason ?? "").includes('got "gap-b wants-b"'));
  assert.ok(filteredRound, `被过滤的 gap-b 请求必须有 WAIT 轮记录（⛔ 静默换成候选）：${JSON.stringify(readRoundLines(root).map((r) => r.stop_reason))}`);
  assert.match(String(filteredRound.stop_reason), /^selector-no-valid-pick/, "成因与 pool-empty / infra 分形（硬规则 3b）");
});


test("AC129 pure — resourceGateCheck: exit 0 ⇒ GO; exit 1 ⇒ WAIT (fail-closed)", () => {
  assert.equal(resourceGateCheck("/r", ["node", "-e", "process.exit(0)"]).go, true);
  const wait = resourceGateCheck("/r", ["node", "-e", "process.exit(1)"]);
  assert.equal(wait.go, false, "non-zero exit ⇒ WAIT");
  assert.match(wait.reason, /WAIT/);
  const missing = resourceGateCheck("/r", ["definitely-no-such-binary-xyz"]);
  assert.equal(missing.go, false, "spawn failure ⇒ fail-closed WAIT");
});
