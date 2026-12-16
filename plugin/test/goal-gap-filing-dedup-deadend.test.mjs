// @test-group serial
// goal-gap-filing-dedup-deadend.test.mjs — 立案死局：`not-filed/deduped-by-skill` 必须被消费，
// ⛔ 不得原样重发（tasks/gap-meta-reconcilegoalfiling）。
//
// 缺陷：一个 regressed 缺口（判据此刻为假、既有认领已 done/superseded）每轮 spawn 一条 filing agent；
// agent 在 `quay:quay-file-task` 的去重步骤停下 ⇒ 下一轮核对写 `not-filed / deduped-by-skill`，然后
// driver **原样重发同一条 prompt**。这条终态没有消费者，于是同一 AC 被无限重派而永远没有载体
// （生产读数 `.quay/goal-filing.jsonl`：30 条 deduped-by-skill / 20 个 AC，其中 AC-973 三天 5 次）。
//
// 本文件钉住的是**三级梯子**（`goalFilingDeadEnds` 算，`runGapSpawnPass` 消费）：
//   ① 第一轮派**普通** prompt；核对写 `deduped-by-skill` + `deadEnd:true` + `blockedBy`（谁挡的）
//   ② 第二轮 ⛔ **不复现同一条 spawn**：派的是升级 prompt（逐字节 = `buildGapWorkerPrompt(…, escalation)`），
//     升级段点名两种合法载体（真载体任务 / 显式 needs-human 载体）
//   ③ **负控（本文件能取假的那条腿）**：非 regressed 的 `gap` 态、同一份台账 ⇒ 第二轮 prompt 与第一轮
//     **逐字相同**（⛔ 升级）。把 regressed 判据拆掉 ⇒ ③ 立刻红。
//   ④ 升级也去重 ⇒ 耗尽级死局：⛔ 不再 spawn（节流 `dead-end`，`nextEligibleAt:null`），读数 `ask-human`
//   ⑤ `filed` 终态把连续计数清零（真的立了案 ⇒ 回到普通 prompt）
//   ⑥ 旧行（缺 `gapState`/`deadEnd`）⇒ 计数成 `unattributed`，⛔ 猜成死局、⛔ 静默丢弃
//   ⑦ 轮记录接线：夹具台账首行 = `spawned` + `not-filed/deduped-by-skill`，真跑 `runGoalRound` ⇒
//     `filing_deadends` 逐条可读，且该轮**不派**同一条 spawn（派的是升级 prompt）
//
// Run: node --test plugin/test/goal-gap-filing-dedup-deadend.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  appendGoalFilingRow,
  buildGapWorkerPrompt,
  goalFilingDeadEnds,
  goalFilingLedgerPath,
  goalFilingPromptSha,
  isRegressedFilingState,
  readGoalFilingLedger,
  readTaskFacts,
  reconcileGoalFiling,
  REGRESSED_FILING_STATES,
  runGoalRound,
} from "../scripts/goal-driver.ts";
import {
  HOUR,
  T0,
  repoRoot,
  spawnPass,
  tmpdir,
  writeStandingGoalFile,
} from "./helpers/goal-driver-harness.mjs";

/** 冷却关掉：本文件量的是**梯子**，⛔ 不是「6 小时冷却碰巧挡住」（那个另有 s16 的用例守着）。 */
const NO_COOLDOWN = { perAcCooldownMs: 0, perAcPerDay: 10 };

/** 一条 regressed 缺口（判据此刻为假、既有认领已 done）——`active-goal-violated` 是生产上的形状。 */
const regressedGap = (ac = "AC-001") => ({ goal: "GOAL-001", ac, state: "active-goal-violated", taskCount: 1 });

/** 写一条 `tasks/<id>.md`（只带 readTaskFacts 读的那几个 frontmatter 字段）。 */
function writeClaim(root, { id, status = "done", goalAc = null }) {
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const fm = ["---", `id: ${id}`, "title: t", `status: ${status}`];
  if (goalAc !== null) fm.push(`goal_ac: ${goalAc}`);
  fm.push("---", "", "body", "");
  const file = path.join(root, "tasks", `${id}.md`);
  fs.writeFileSync(file, fm.join("\n"));
  return file;
}

/** 钉 mtime（核对口径「spawn 之后有没有新文件」的唯一输入）。 */
function setMtime(file, ms) {
  fs.utimesSync(file, new Date(ms), new Date(ms));
}

/** 台账里的 `spawned` 行（按文件顺序 = 时序）。 */
function spawnedRows(ledgerPath) {
  const read = readGoalFilingLedger(ledgerPath);
  assert.equal(read.readable, true, "台账必须可读");
  return read.rows.filter((r) => r.state === "spawned");
}

/** 台账里某 requestId 的终态行（⛔ 按 requestId 取，不按行号——行序不是契约）。 */
function terminalRows(ledgerPath, requestId) {
  return readGoalFilingLedger(ledgerPath).rows.filter(
    (r) => r.requestId === requestId && (r.state === "filed" || r.state === "not-filed"),
  );
}

/** 跑一轮 spawn pass（`gapWorkerCmd: "true"` = 真子进程但零成本；prompt 是 argv 末项）。 */
function round(root, gaps, nowMs, filingRound) {
  return spawnPass(root, gaps, {
    filingLedgerPath: goalFilingLedgerPath(root),
    filingThrottle: NO_COOLDOWN,
    filingRound,
    now: () => new Date(nowMs),
  });
}

/** 核验上一轮留下的 open 意图行（写终态）。 */
async function reconcileAt(root, nowMs) {
  return reconcileGoalFiling(root, await readTaskFacts(root), {
    ledgerPath: goalFilingLedgerPath(root),
    now: () => new Date(nowMs),
  });
}

/** 手写一条「意图行 + 死局终态行」对（夹具形态 = 本任务 AC 逐字描述的「first row is spawned +
 *  not-filed/deduped-by-skill」）。⛔ 不手拼 JSON：经被测代码自己的 appendGoalFilingRow 写。 */
function seedDeadEnd(ledgerPath, { ac, gapState, blockedBy, atMs, requestId = "seed-1" }) {
  const at = new Date(atMs).toISOString();
  const a = appendGoalFilingRow(ledgerPath, {
    state: "spawned",
    requestId,
    ac,
    goal: "GOAL-001",
    at,
    promptSha: goalFilingPromptSha(buildGapWorkerPrompt({ goal: "GOAL-001", ac, state: gapState, taskCount: 0 }, "g", ac, "e", "/repo")),
    round: "R-seed",
    taskCount: 0,
    gapState,
  });
  assert.equal(a.ok, true, `种子意图行必须真的写进去（${a.error}）`);
  const b = appendGoalFilingRow(ledgerPath, {
    state: "not-filed",
    requestId,
    ac,
    goal: "GOAL-001",
    at: new Date(atMs + 60_000).toISOString(),
    spawnedAt: at,
    taskId: null,
    reason: "deduped-by-skill",
    gapState,
    blockedBy,
    deadEnd: true,
  });
  assert.equal(b.ok, true, `种子终态行必须真的写进去（${b.error}）`);
}

// ── ①② 两轮真跑：普通 prompt → 死局 → 升级 prompt（⛔ 同一条 spawn） ──────────────────────────

test("①② regressed 去重死局：第二轮 ⛔ 不复现同一条 spawn，改为升级 prompt（点名两种载体）", async () => {
  const tmp = tmpdir("deadend");
  try {
    const gap = regressedGap();
    const claim = writeClaim(tmp, { id: "prior-claim", status: "done", goalAc: gap.ac });
    const ledger = goalFilingLedgerPath(tmp);

    // ── 第一轮：普通 prompt（此前没见过任何立案记录）
    const r1 = round(tmp, [gap], T0, "R1");
    assert.equal(r1.spawned, 1, "第一轮照常派一次");
    assert.equal(r1.deadEnds.evaluated, true);
    assert.deepEqual(r1.deadEnds.deadEnds, [], "第一轮之前零条死局（查过且零条 = 测量，⛔ 没查成）");
    // 既有认领钉在 spawn **之前**（去重谓词看的正是「已有一条认领」）。
    setMtime(claim, T0 - 60_000);
    const plainPrompt = buildGapWorkerPrompt(gap, "g", gap.ac, "e", tmp);
    const first = spawnedRows(ledger)[0];
    assert.equal(first.promptSha, goalFilingPromptSha(plainPrompt), "第一轮派的是**普通** prompt");
    assert.equal(first.gapState, gap.state, "意图行带上缺口态（下一轮据此判死局）");

    // ── 核对：零新文件 + 已有认领 ⇒ deduped-by-skill，且被标成**死局**（regressed 臂）
    const rec = await reconcileAt(tmp, T0 + 60_000);
    const entry = rec.reconciled[0];
    assert.equal(entry.state, "not-filed");
    assert.equal(entry.reason, "deduped-by-skill");
    const term = terminalRows(ledger, entry.requestId).at(-1);
    assert.equal(term.deadEnd, true, "regressed 臂里的去重是死局（done 认领不算重复）");
    assert.deepEqual(term.blockedBy, ["prior-claim"], "「谁挡的」逐条落盘（⛔ 恒 null）");
    assert.equal(term.gapState, gap.state, "终态行带着缺口态（跨行可读）");

    // ── 第二轮：⛔ 不得复现同一条 spawn
    const r2 = round(tmp, [gap], T0 + 2 * 60_000, "R2");
    assert.equal(r2.deadEnds.deadEnds.length, 1, "死局读数逐条可读");
    const dead = r2.deadEnds.deadEnds[0];
    assert.equal(dead.ac, gap.ac);
    assert.equal(dead.attempts, 1);
    assert.equal(dead.rung, "escalate", "一次死局 ⇒ 升级（还没到耗尽）");
    assert.equal(dead.action, "escalated-filing");
    assert.deepEqual(dead.blockedBy, ["prior-claim"]);

    const rows = spawnedRows(ledger);
    assert.equal(rows.length, 2, "第二轮**确实又派了一次**（⛔ 靠冷却碰巧不派来通过本判据）");
    assert.notEqual(rows[1].promptSha, rows[0].promptSha, "⛔ 第二轮不得复现同一条 spawn");
    const escalated = buildGapWorkerPrompt(gap, "g", gap.ac, "e", tmp, { attempts: 1, blockedBy: ["prior-claim"] });
    assert.equal(rows[1].promptSha, goalFilingPromptSha(escalated), "派的是升级 prompt（逐字节可核，⛔ 口径近似）");
    // 升级段 = 「surface 之后这条 AC 只能以载体收尾」的可核形态：两条合法出口都写死在 prompt 里。
    assert.ok(escalated.includes("REAL CARRIER"), "出口 (a)：带 goal_ac 的真载体任务");
    assert.ok(escalated.includes(`goal_ac: ${gap.ac}`), "出口 (a) 逐字点名该 AC 的 goal_ac");
    assert.ok(escalated.includes("status: needs-human"), "出口 (b)：显式 needs-human 载体");
    assert.ok(escalated.includes("Do NOT terminate this round with another dedup stop"), "⛔ 再因去重停下不是合法出口");
    assert.ok(!plainPrompt.includes("REAL CARRIER"), "对照：普通 prompt 没有升级段");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ③ 负控：非 regressed 的 `gap` 态去重 ⛔ 升级（第二轮 prompt 逐字相同） ──────────────────────

test("③ 负控（取假臂）：`gap` 态的去重是**对的** ⇒ ⛔ 升级，第二轮 prompt 与第一轮逐字相同", async () => {
  const tmp = tmpdir("nogapupgrade");
  try {
    const gap = { goal: "GOAL-001", ac: "AC-002", state: "gap", taskCount: 1 };
    const claim = writeClaim(tmp, { id: "prior-claim-2", status: "done", goalAc: gap.ac });
    const ledger = goalFilingLedgerPath(tmp);

    const r1 = round(tmp, [gap], T0, "R1");
    setMtime(claim, T0 - 60_000);
    assert.equal(r1.spawned, 1);
    const rec = await reconcileAt(tmp, T0 + 60_000);
    assert.equal(rec.reconciled[0].reason, "deduped-by-skill");
    const term = terminalRows(ledger, rec.reconciled[0].requestId).at(-1);
    assert.equal(term.deadEnd, false, "判过且**不是**死局（`gap` 态的既有认领确实是重复）");

    const r2 = round(tmp, [gap], T0 + 2 * 60_000, "R2");
    assert.deepEqual(r2.deadEnds.deadEnds, [], "`gap` 态不进死局读数");
    assert.equal(r2.spawned, 1);
    const rows = spawnedRows(ledger);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].promptSha, rows[0].promptSha,
      "取假臂：拆掉 regressed 判据 ⇒ 这里会变成升级 prompt 而断言失败（本文件因此能取假）");
    // 直接钉住口径：即便**传了** escalation，非 regressed 态也⛔ 追加升级段（⛔ 诱导它重复立案）。
    const forced = buildGapWorkerPrompt(gap, "g", gap.ac, "e", tmp, { attempts: 1, blockedBy: ["prior-claim-2"] });
    assert.ok(!forced.includes("REAL CARRIER"), "非 regressed 态即使传入 escalation 也不得出现升级段");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ④ 升级也去重 ⇒ 耗尽级死局：⛔ 不再 spawn ───────────────────────────────────────────────────

test("④ 连续两次去重 ⇒ 耗尽级死局：⛔ 不再 spawn（`dead-end`，`nextEligibleAt:null`），交人", async () => {
  const tmp = tmpdir("exhausted");
  try {
    const gap = regressedGap();
    const claim = writeClaim(tmp, { id: "prior-claim", status: "done", goalAc: gap.ac });
    const ledger = goalFilingLedgerPath(tmp);

    // 第一轮（普通）+ 核对 ⇒ 死局 #1
    round(tmp, [gap], T0, "R1");
    setMtime(claim, T0 - 60_000);
    await reconcileAt(tmp, T0 + 60_000);
    // 第二轮（升级）+ 核对 ⇒ 死局 #2（升级也没能产出载体）
    round(tmp, [gap], T0 + 2 * 60_000, "R2");
    const rec2 = await reconcileAt(tmp, T0 + 3 * 60_000);
    assert.equal(rec2.reconciled.at(-1).reason, "deduped-by-skill");

    const before = spawnedRows(ledger).length;
    const r3 = round(tmp, [gap], T0 + 4 * 60_000, "R3");
    assert.equal(r3.spawned, 0, "⛔ 耗尽级死局不再 spawn（⛔「再等冷却发同一条」）");
    assert.equal(spawnedRows(ledger).length, before, "台账里没有新的意图行");
    assert.equal(r3.throttle.throttled.length, 1);
    const t = r3.throttle.throttled[0];
    assert.equal(t.reason, "dead-end", "成因是**死局**，⛔ 与 cooldown / daily-cap 同形");
    assert.equal(t.nextEligibleAt, null, "⛔ 不排期（「没有下一次自动尝试」与「已排定」不同形）");
    assert.equal(t.deadEndAttempts, 2);
    assert.deepEqual(t.blockedBy, ["prior-claim"]);
    const d = r3.deadEnds.deadEnds[0];
    assert.equal(d.rung, "exhausted");
    assert.equal(d.action, "ask-human", "surface 的下一步归人，⛔ 再派 agent");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑤ `filed` 终态把连续计数清零 ──────────────────────────────────────────────────────────────

test("⑤ 真的立了案（`filed` 终态）⇒ 死局链清零，下一轮回到普通 prompt", async () => {
  const tmp = tmpdir("filedreset");
  try {
    const gap = regressedGap();
    const ledger = goalFilingLedgerPath(tmp);
    seedDeadEnd(ledger, { ac: gap.ac, gapState: gap.state, blockedBy: ["prior-claim"], atMs: T0 });
    // 死局成立（对照臂：同一个函数、同一个台账，只差下面追加的 `filed` 行）
    assert.equal(goalFilingDeadEnds(readGoalFilingLedger(ledger), ledger).deadEnds.length, 1);

    // 另一次立案真的立了案 ⇒ 链断
    const at = new Date(T0 + 120_000).toISOString();
    const w1 = appendGoalFilingRow(ledger, {
      state: "spawned", requestId: "seed-2", ac: gap.ac, goal: "GOAL-001", at,
      promptSha: "0".repeat(16), round: "R-seed-2", taskCount: 0, gapState: gap.state,
    });
    assert.equal(w1.ok, true);
    const w2 = appendGoalFilingRow(ledger, {
      state: "filed", requestId: "seed-2", ac: gap.ac, goal: "GOAL-001", at: new Date(T0 + 180_000).toISOString(),
      spawnedAt: at, taskId: "real-carrier", reason: null, gapState: gap.state,
    });
    assert.equal(w2.ok, true);

    const after = goalFilingDeadEnds(readGoalFilingLedger(ledger), ledger);
    assert.equal(after.evaluated, true);
    assert.deepEqual(after.deadEnds, [], "`filed` 把死局链清零（「真的立了案」是一个测量）");
    // 下一轮的选取面也据此回到普通 prompt：没有任何候选被 `dead-end` 挡下。
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
    const r = round(tmp, [gap], T0 + 7 * HOUR, "R3");
    assert.equal(r.throttle.throttled.length, 0, "没有死局/冷却阻挡");
    const row = spawnedRows(ledger).at(-1);
    assert.equal(row.promptSha, goalFilingPromptSha(buildGapWorkerPrompt(gap, "g", gap.ac, "e", tmp)),
      "回到普通 prompt（死局已清零）");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑥ 旧行（缺 gapState / deadEnd）⇒ 计数成 unattributed，⛔ 猜成死局 ─────────────────────────

test("⑥ 旧行缺 `gapState`/`deadEnd` ⇒ `unattributed` 计数（⛔ 猜成死局、⛔ 静默丢弃）", () => {
  const tmp = tmpdir("legacy");
  try {
    const ledger = goalFilingLedgerPath(tmp);
    const at = new Date(T0).toISOString();
    const a = appendGoalFilingRow(ledger, {
      state: "spawned", requestId: "old-1", ac: "AC-009", goal: "GOAL-001", at,
      promptSha: "0".repeat(16), round: "R-old", taskCount: 0, // ⛔ 无 gapState（旧行形态）
    });
    assert.equal(a.ok, true);
    const b = appendGoalFilingRow(ledger, {
      state: "not-filed", requestId: "old-1", ac: "AC-009", goal: "GOAL-001",
      at: new Date(T0 + 60_000).toISOString(), spawnedAt: at, taskId: null, reason: "deduped-by-skill", // ⛔ 无 deadEnd
    });
    assert.equal(b.ok, true);

    const de = goalFilingDeadEnds(readGoalFilingLedger(ledger), ledger);
    assert.equal(de.evaluated, true);
    assert.deepEqual(de.deadEnds, [], "缺值的旧行 ⛔ 被猜成死局（硬规则 6：缺值 = 未查）");
    assert.equal(de.unattributed, 1, "但也⛔ 静默丢弃：「可能有死局、载体没记够」本身就是读数");
    // 台账读不动是**独立取值**（⛔ 与「查过且零条」同形，硬规则 3b）。
    const broken = goalFilingDeadEnds({ readable: false, rows: [], cause: "ledger-unreadable: EACCES" }, ledger);
    assert.equal(broken.evaluated, false);
    assert.equal(broken.cause, "ledger-unreadable: EACCES");
    assert.deepEqual(broken.deadEnds, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑦ 轮记录接线：夹具台账首行 = spawned + not-filed/deduped-by-skill，真跑 runGoalRound ───────

test("⑦ 轮记录 `filing_deadends` 逐条可读，且该轮派的是升级 prompt（⛔ 同一条 spawn）", async () => {
  const tmp = tmpdir("round");
  try {
    fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
    writeStandingGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
    writeStandingGoalFile(tmp, { id: "AC-002", status: "achieved", kind: "criterion", goal: "GOAL-001", criterion: "exit 1" });
    writeClaim(tmp, { id: "prior-claim", status: "done", goalAc: "AC-002" });
    const ledger = goalFilingLedgerPath(tmp);
    // 夹具：首行 = spawned + not-filed/deduped-by-skill（regressed 臂）。时间放在冷却之外，
    // 使本轮真的会派 —— 否则「没有复现同一条 spawn」会因为冷却而恒真（⛔ 空转判据）。
    seedDeadEnd(ledger, {
      ac: "AC-002", gapState: "active-goal-violated", blockedBy: ["prior-claim"], atMs: T0 - 7 * HOUR,
    });
    const seededSha = spawnedRows(ledger)[0].promptSha;

    const r = await runGoalRound(tmp, {
      scriptRoot: repoRoot,
      gapWorkerCmd: "true",
      resourceGateArgv: ["true"],
      spawnCap: 5,
      now: () => new Date(T0),
    });
    const v = r.fact.value;
    assert.equal(v.filing_deadends.evaluated, true, "每轮都读（⛔ 恒残缺）");
    assert.equal(v.filing_deadends.deadEnds.length, 1);
    const d = v.filing_deadends.deadEnds[0];
    assert.equal(d.ac, "AC-002");
    assert.equal(d.gapState, "active-goal-violated");
    assert.equal(d.rung, "escalate");
    assert.equal(d.action, "escalated-filing");
    assert.deepEqual(d.blockedBy, ["prior-claim"]);
    assert.equal(d.attempts, 1);

    assert.equal(v.spawned, 1, "冷却已过 ⇒ 本轮照常派（⛔ 死局的含义不是「永远不派」）");
    const fresh = spawnedRows(ledger).at(-1);
    assert.notEqual(fresh.promptSha, seededSha, "⛔ 该轮不得复现同一条 spawn");
    assert.equal(
      fresh.promptSha,
      goalFilingPromptSha(buildGapWorkerPrompt(
        // 标题/expect 取夹具记录里的值（`writeStandingGoalFile` 写 `title: t`、无 `expect` 字段）：
        // 期望值必须来自真记录，⛔ 用一个「差不多的 prompt」比 sha。
        { goal: "GOAL-001", ac: "AC-002", state: "active-goal-violated", taskCount: 1 },
        "t", "t", "", tmp, { attempts: 1, blockedBy: ["prior-claim"] },
      )),
      "派的是升级 prompt（逐字节可核）",
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑧ 枚举不是布尔：regressed 臂是具名取值，⛔ 与 `gap` 折叠 ───────────────────────────────────

test("⑧ regressed 臂是具名集合（枚举，⛔ 布尔）：`gap` 不在其中，四个 regressed 态都在", () => {
  assert.deepEqual([...REGRESSED_FILING_STATES].sort(), [
    "active-goal-violated", "frozen-violated", "standing-violated", "workable",
  ]);
  for (const s of ["active-goal-violated", "frozen-violated", "standing-violated", "workable"]) {
    assert.equal(isRegressedFilingState(s), true, `${s} 属 regressed 臂`);
  }
  for (const s of ["gap", "world-gated", "unclassified", "in-progress", "standing-ok", null, undefined]) {
    assert.equal(isRegressedFilingState(s), false, `${String(s)} ⛔ 属 regressed 臂`);
  }
});
