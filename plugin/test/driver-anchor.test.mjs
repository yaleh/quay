// driver-anchor.test.mjs — GOAL-017/AC-255（SPEC-unified-quay-server §7 阶段 C + §6.1 + §6.9 + §6.10）。
//
// 本文件覆盖的是**生产默认路径**（单进程 anchor 承载六个 kind 的常驻循环）。
// ⚠️ 与之成对的是 plugin/test/driver-runtime.test.mjs —— 那个文件显式钉住 `QUAY_DRIVER_LEGACY_SUPERVISOR=1`
// 测**被保留为可回退形态**的多进程 supervisor 路径。⛔ 只看任一个都不是完整覆盖。
//
// 判据（逐条可取假）：
//   AC1  收敛直接量：承载 kind 循环的长驻进程数 = **1**（`ps` 直接量，⛔ 不是「pid 文件数」）；
//        六个 `.quay/<prefix>.pid` 都指向**同一个** pid ⇒ criterion 的去重计数 = 1。
//   AC2  AC-255 的 criterion 逐字 exit 0（两个条件同时成立）——判据从 goals/ 文件里**读出来跑**，
//        ⛔ 不在这里手抄一份（两份 = 漂移；判据的正本只有 goals/AC-255-*.md 一处）。
//   AC3  负控制两半各自取假：① 心跳停摆/推旧 ⇒ exit 1 且报出该 kind 名；② 多一个匹配 glob 的活 pid
//        ⇒ exit 1 且报出正确文件数。
//   AC4  六心跳在收敛后仍被写（产物读数，⛔ 不从「进程在」推导）。
//   AC6  `stop --kind X` **只停 X**：其余 kind 的 round 心跳不中断（§6.9 不变式 2），且 X 的在飞子进程
//        不被杀（§6.9 不变式 3）。
//   §6.10 anchor 崩溃 ⇒ 六个 kind 一起没；anchor 里**单个 kind 的循环抛错** ⇒ 不波及其余 kind
//        （事件循环层独立错误边界 + 重启计数，见 anchor 日志）。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import yaml from "yaml";
import {
  DRIVER_KINDS,
  KNOWN_KINDS,
  preferredAnchorKernel,
} from "../scripts/driver-runtime.ts";
// AC-184 自刷新推迟（gap-anchor-self-refresh-defer-while-inflight）：纯判定 + 子进程 harness 都直接 import
// **本 worktree** 的 driver-anchor.ts（见下面该节头注释：经 `quay driver` 起的 anchor 优先主检出那份内核
// ⇒ 那条路结构上验不到本 worktree 对它的改动）。
import { decideRefreshDefer, shutdownWaitReading } from "../scripts/driver-anchor.ts";
// ⚠️ 本文件**只剩** anchor 进程边界那半边（收敛 / 心跳判据 / stop --kind / 崩溃边界 / 双派发硬闸）。
//    「内核源树 + 陈旧 bundle 动作面」那 8 个 test() 已按功能边界拆到 `driver-anchor-bundle.test.mjs`
//    （gap-ac281-develop-ci-test-job-wallclock-under-30s：`node --test` 只在文件之间并行，单文件 43.1s
//    的地板抬并发无解，只能拆文件）。⛔ 两个文件合起来才是这块的完整覆盖，只看任一个都不是。

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const KERNEL = path.join(REPO_ROOT, "plugin", "scripts", "driver-runtime.ts");
const ANCHOR_SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "driver-anchor.ts");

// ── 夹具的 fake driver 必须与 anchor **进程实际加载的那一份** kernel 同源 ──────────────────────────
//
// anchor 进程经 preferredAnchorKernel() 解析要跑的内核：**优先主检出**（AC-184/AC-255：常驻 anchor 的
// 生存期⛔ 不绑在短命 worktree 路径上 —— 见 driver-runtime.ts 的 preferredAnchorKernel 注释）。
// 而 `registerKindStop` / `requestKindStop` 的停机登记表是**模块级**的（driver-anchor.ts 头注释：
// 「在本进程里只有一个模块实例，登记表才与各 kind 看到的是同一张」）。
//
// ⇒ 从 worktree 里跑本文件时，anchor 跑主检出那份、夹具若 import worktree 那份 ⇒ **两张独立的登记表**
//   ⇒ `requestKindStop(kind)` 置的不是夹具那个 kind 读的那个标志 ⇒ `stop --kind X` 永远等不到该 kind
//   收尾，等满 60s 后 exit 1（与「该 kind 的循环真的挂了」**同形**，但真因是夹具自造的）。
//   实测对照（同一棵树，只改这一行 import）：import worktree 那份 ⇒ stop 60543ms / exit 1；
//   import 主检出那份 ⇒ stop 1099ms / exit 0。
//
// ⚠️ 已知边界（如实标注，⛔ 不伪装成全测）：本文件因此验的是**anchor 实际加载的那份**内核 ——
//   在 worktree 里就 = 主检出那份 ⇒ **worktree 中对 anchor 内核本身的改动不会被本文件验到**
//   （driver-runtime.ts 已明记该形态「结构上无法自测」）。这是形态的性质，⛔ 不是夹具能绕开的。
const _anchorKernel = preferredAnchorKernel();
assert.ok(
  _anchorKernel,
  "preferredAnchorKernel() resolves — 取不到 ⇒ anchor 的 start/stop 语义无从测起（⛔ 不静默回退到一个自造的路径）",
);
const DRIVER_RUNTIME_ABS = path.join(
  path.dirname(_anchorKernel.path),
  _anchorKernel.stripTypes ? "driver-runtime.ts" : "driver-runtime.js",
);
assert.ok(
  fs.existsSync(DRIVER_RUNTIME_ABS),
  `夹具的 fake driver 必须 import anchor 自己那份 runtime（${DRIVER_RUNTIME_ABS}）—— 否则停机登记表分裂`,
);

// ── 夹具 ───────────────────────────────────────────────────────────────────────────────────────────
//
// 一个 fake driver：导出 `main(argv)`（⇒ anchor 经**既有入口**在进程内调用它，与真实 kind 同一条码路），
// 自写 `--pid-file`（pidSelf 语义：写者是驱动自己），并按 interval 追写 round 心跳载体，直到 anchor
// 经 `requestKindStop` 请求它停机。⛔ 它刻意**不**实现任何派发逻辑——本文件测的是进程边界，不是判定。
function fakeDriverSource(kind) {
  const spec = DRIVER_KINDS[kind];
  const carrier = spec.carriers.find((c) => c.endsWith("-round.jsonl")) ?? spec.carriers[0];
  return `import fs from "node:fs";
import path from "node:path";
import { registerKindStop } from ${JSON.stringify(DRIVER_RUNTIME_ABS)};

export async function main(argv) {
  const args = argv.slice(2);
  const get = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const root = get("--root");
  const pidFile = get("--pid-file");
  const interval = Number(get("--interval") ?? 150);
  if (pidFile) fs.writeFileSync(pidFile, String(process.pid) + "\\n", "utf8");
  // §6.9 不变式 3 的观测点：本 kind 若有"在飞子进程"，它必须活过 stop。夹具里由 env 传一个命令。
  if (process.env.FAKE_CHILD_CMD) {
    const { spawn } = await import("node:child_process");
    const child = spawn(process.env.FAKE_CHILD_CMD, { shell: true, stdio: "ignore", detached: false });
    fs.writeFileSync(path.join(root, ".quay", ${JSON.stringify(kind)} + "-child.pid"), String(child.pid), "utf8");
  }
  const ctl = registerKindStop(${JSON.stringify(kind)});
  const file = path.join(root, ".quay", ${JSON.stringify(carrier)});
  // FAKE_IGNORE_STOP=1 ⇒ 循环**不响应**停机（模拟「在飞 worker 无超时」那种无界收尾），用来把
  // anchor 的有界停机宽限做成确定性的。
  const ignoreStop = process.env.FAKE_IGNORE_STOP === "1";
  let round = 0;
  while (ignoreStop || !ctl.requested()) {
    round += 1;
    try { fs.appendFileSync(file, JSON.stringify({ round, ts: new Date().toISOString().slice(0, 19) + "Z", pid: process.pid }) + "\\n"); } catch {}
    await new Promise((r) => setTimeout(r, interval));
  }
  return 0;
}
`;
}

function makeFixture(tag, kinds = KNOWN_KINDS) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `anchor-${tag}-`));
  const scripts = path.join(root, "plugin", "scripts");
  fs.mkdirSync(scripts, { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  for (const kind of kinds) fs.writeFileSync(path.join(scripts, DRIVER_KINDS[kind].driver), fakeDriverSource(kind), "utf8");
  return root;
}

/** 跑 `quay driver <verb>` —— 直接跑内核（内核就是 CLI 的真正实现入口，`cli/driver.ts` 是薄壳）。 */
function kernel(args, root, extraEnv = {}) {
  return spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", KERNEL, ...args], {
    encoding: "utf8",
    // QUAY_ANCHOR_SHUTDOWN_GRACE_MS 缺省 120s（生产值）——测试缝调小，使有界停机在测试里是确定性的。
    env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(root, "plugin"), QUAY_ANCHOR_SHUTDOWN_GRACE_MS: "3000", ...extraEnv },
    timeout: 60_000,
  });
}

function anchorPidOf(root) {
  const p = path.join(root, ".quay", "anchor.pid");
  return fs.existsSync(p) ? Number(fs.readFileSync(p, "utf8").trim()) : null;
}

function killAnchor(root) {
  const pid = anchorPidOf(root);
  if (pid) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
}

/** 六个 kind 的存活进程数（**直接量**：读每个 `.quay/<prefix>.pid` 的内容再 `kill -0`，按 pid 去重）。
 *  这正是 AC-255 的 criterion 数的那一个量，⛔ 不是「有几个 pid 文件」。 */
function distinctLiveDriverPids(root) {
  const seen = new Set();
  for (const kind of KNOWN_KINDS) {
    const p = path.join(root, ".quay", `${DRIVER_KINDS[kind].prefix}.pid`);
    if (!fs.existsSync(p)) continue;
    const pid = Number(fs.readFileSync(p, "utf8").trim());
    if (!Number.isInteger(pid)) continue;
    try { process.kill(pid, 0); seen.add(pid); } catch { /* dead */ }
  }
  return seen;
}

// ── AC-255 的 criterion：从 goals/ 文件里读出来跑（⛔ 不手抄一份） ────────────────────────────────────
function loadCriterion() {
  const dir = path.join(REPO_ROOT, "goals");
  const file = fs.readdirSync(dir).find((f) => f.startsWith("AC-255-"));
  assert.ok(file, "goals/AC-255-*.md exists (the criterion's single source of truth)");
  // 目标文件是 frontmatter 文档（`---` 包裹）——取**第一份**文档，⛔ 不让结尾的 `---` 把 parse 变成多文档。
  const raw = fs.readFileSync(path.join(dir, file), "utf8");
  const lines = raw.split("\n");
  assert.equal(lines[0].trim(), "---", "the goal file opens with a frontmatter fence");
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  assert.ok(end > 0, "the goal file closes the frontmatter fence");
  const doc = yaml.parse(lines.slice(1, end).join("\n"));
  assert.equal(doc.id, "AC-255");
  assert.equal(typeof doc.criterion, "string");
  return doc.criterion;
}

/** 逐字跑 criterion：**整段 shell 片段原样交给 bash**（criterion 正文本来就是 `python3 - <<'P' … P`
 *  的 shell 片段），cwd = 被测工作区（criterion 用相对 `.quay/` 路径，与生产一致）。⛔ 不剥壳、不重写。 */
function runCriterion(root) {
  const r = spawnSync("bash", ["-c", loadCriterion()], { encoding: "utf8", cwd: root, timeout: 60_000 });
  return { code: r.status, stderr: r.stderr ?? "", stdout: r.stdout ?? "" };
}

/** 把某 kind 的心跳载体推旧到指定分钟前（负控制用；改写最后一条记录的 ts，⛔ 不是 touch mtime
 *  ——criterion 读的是**最后一条记录的 ts**，mtime 推旧对它无效，那正是它的设计）。 */
function ageCarrier(root, kind, minutes) {
  const carrier = DRIVER_KINDS[kind].carriers.find((c) => c.endsWith("-round.jsonl")) ?? DRIVER_KINDS[kind].carriers[0];
  const file = path.join(root, ".quay", carrier);
  const lines = fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "");
  const last = JSON.parse(lines[lines.length - 1]);
  last.ts = new Date(Date.now() - minutes * 60_000).toISOString().slice(0, 19) + "Z";
  lines[lines.length - 1] = JSON.stringify(last);
  fs.writeFileSync(file, lines.join("\n") + "\n", "utf8");
}

async function waitFor(fn, ms, what) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

function cleanup(root) {
  killAnchor(root);
  // 夹具的 fake 子进程（FAKE_CHILD_CMD）也一并收掉，⛔ 不留孤儿。
  const childPidFile = path.join(root, ".quay", "worker-child.pid");
  if (fs.existsSync(childPidFile)) {
    const pid = Number(fs.readFileSync(childPidFile, "utf8").trim());
    if (Number.isInteger(pid)) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
  }
  fs.rmSync(root, { recursive: true, force: true });
}

// ── AC1 / AC2 / AC4：收敛 + criterion 逐字 exit 0 + 六心跳仍被写 ──────────────────────────────────


test("AC1/AC2/AC4 — 六个 kind 收进**一个** anchor：去重存活 pid = 1，且 AC-255 的 criterion 逐字 exit 0", async (t) => {
  const root = makeFixture("conv");
  t.after(() => cleanup(root));
  for (const kind of KNOWN_KINDS) {
    const r = kernel(["start", "--kind", kind, "--root", root, "--confirm-timeout", "20"], root);
    assert.equal(r.status, 0, `start --kind ${kind} exits 0 (stderr: ${r.stderr})`);
  }
  // AC1 直接量：**一个**承载进程（anchor），六个 pid 文件全指向它。
  const pids = distinctLiveDriverPids(root);
  assert.equal(pids.size, 1, `exactly ONE live process carries all six loops (got ${[...pids].join(",")})`);
  const anchorPid = anchorPidOf(root);
  assert.equal([...pids][0], anchorPid, "the carrying pid is the anchor's own pid");
  for (const kind of KNOWN_KINDS) {
    const pf = path.join(root, ".quay", `${DRIVER_KINDS[kind].prefix}.pid`);
    assert.ok(fs.existsSync(pf), `${kind}: per-kind pid carrier exists`);
    assert.equal(Number(fs.readFileSync(pf, "utf8").trim()), anchorPid, `${kind}: pid carrier names the anchor`);
  }
  // ⛔ 阶段 C 退役了 supervisor：⛔ 不得残留 supervisor pid 文件（残留会让 aliveness 报 stale_supervisor_pidfile）。
  for (const kind of KNOWN_KINDS) {
    assert.ok(!fs.existsSync(path.join(root, ".quay", `${DRIVER_KINDS[kind].prefix}-supervisor.pid`)), `${kind}: no supervisor pid file`);
  }
  // 一个 OS 进程（直接量）：`ps` 只有 anchor 一行带 driver-anchor。
  // ⛔ 按**本工作区**过滤（`--root <root>`）：宿主上可能还有别的工作区的 anchor（测试并行时尤其），
  // 数它们会把「本工作区收敛成几个进程」这个量污染成机器全局量（硬规则 4b）。
  const ps = spawnSync("bash", ["-c", `ps -eo args | grep -c "[d]river-anchor.ts __anchor --root ${root}"`], { encoding: "utf8" });
  assert.equal(Number(ps.stdout.trim()), 1, `exactly one anchor process carries THIS workspace (ps said ${ps.stdout.trim()})`);

  // AC4：六个 kind 的心跳**都被写过**（产物读数，⛔ 不从「进程在」推导）。
  await waitFor(
    () => KNOWN_KINDS.every((k) => {
      const carrier = DRIVER_KINDS[k].carriers.find((c) => c.endsWith("-round.jsonl")) ?? DRIVER_KINDS[k].carriers[0];
      return fs.existsSync(path.join(root, ".quay", carrier));
    }),
    20_000,
    "all six round heartbeat carriers to exist",
  );

  // AC2：criterion 逐字跑 ⇒ exit 0（两个条件同时成立）。
  const r = runCriterion(root);
  assert.equal(r.code, 0, `AC-255 criterion exits 0 on the converged form (stderr: ${r.stderr})`);
});

test("AC3① — 心跳半边可取假：停掉一个 kind 的循环并把它的载体推旧到 >60min ⇒ exit 1 且 stderr 报出该 kind；恢复 ⇒ exit 0", async (t) => {
  const root = makeFixture("neg-hb", ["outer", "goal"]);
  t.after(() => cleanup(root));
  assert.equal(kernel(["start", "--kind", "outer", "--root", root, "--confirm-timeout", "20"], root).status, 0, "start outer");
  assert.equal(kernel(["start", "--kind", "goal", "--root", root, "--confirm-timeout", "20"], root).status, 0, "start goal");
  // criterion 要求**六个**载体都在（缺一个 = exit 3 仪器问题）⇒ 补齐另外四个（内容任意，只需有 ts）。
  for (const kind of KNOWN_KINDS) {
    if (kind === "outer" || kind === "goal") continue;
    const carrier = DRIVER_KINDS[kind].carriers.find((c) => c.endsWith("-round.jsonl")) ?? DRIVER_KINDS[kind].carriers[0];
    fs.writeFileSync(path.join(root, ".quay", carrier), JSON.stringify({ ts: new Date().toISOString().slice(0, 19) + "Z" }) + "\n", "utf8");
  }
  await waitFor(() => fs.existsSync(path.join(root, ".quay", "goal-round.jsonl")), 20_000, "goal heartbeat");
  assert.equal(runCriterion(root).code, 0, "baseline: converged + all six fresh ⇒ exit 0");

  // ① 真停掉 goal 的循环（⇒ 它的心跳停写）② 把最后一条 ts 推旧到 61min。
  assert.equal(kernel(["stop", "--kind", "goal", "--root", root], root).status, 0, "stop --kind goal");
  ageCarrier(root, "goal", 61);
  const bad = runCriterion(root);
  assert.equal(bad.code, 1, `stale heartbeat for one kind ⇒ exit 1 (stderr: ${bad.stderr})`);
  assert.match(bad.stderr, /goal/, `stderr names the stalled kind (got: ${bad.stderr})`);
  // ⛔ 命名的是 goal，而 outer 仍新鲜 ⇒ 该读数**区分得出来**（不是一个笼统的「有不新鲜的」）。
  assert.doesNotMatch(bad.stderr, /outer/, `outer is still fresh and must NOT be named (got: ${bad.stderr})`);

  ageCarrier(root, "goal", 0);
  assert.equal(runCriterion(root).code, 0, "restored ⇒ exit 0");
});

test("AC3② — pid 半边可取假：多两个匹配 glob 的**活** pid ⇒ exit 1 且报出正确数；删除 ⇒ exit 0", async (t) => {
  const root = makeFixture("neg-pid", ["outer"]);
  t.after(() => cleanup(root));
  assert.equal(kernel(["start", "--kind", "outer", "--root", root, "--confirm-timeout", "20"], root).status, 0, "start outer");
  for (const kind of KNOWN_KINDS) {
    const carrier = DRIVER_KINDS[kind].carriers.find((c) => c.endsWith("-round.jsonl")) ?? DRIVER_KINDS[kind].carriers[0];
    const p2 = path.join(root, ".quay", carrier);
    if (!fs.existsSync(p2)) fs.writeFileSync(p2, JSON.stringify({ ts: new Date().toISOString().slice(0, 19) + "Z" }) + "\n", "utf8");
  }
  assert.equal(runCriterion(root).code, 0, "baseline: ONE carrying process ⇒ exit 0");

  // 两个**活着的**多余进程，其 pid 记进匹配 `*-driver.pid` 的文件（⛔ 不是「改个文件名」——本控制注入的
  // 是真进程，正是 criterion 该挡的形态）。1 (anchor) + 2 = 3 > 2 ⇒ 必须红。
  const extra = [];
  t.after(() => { for (const c of extra) { try { c.kill("SIGKILL"); } catch { /* gone */ } } });
  for (const n of ["a", "b"]) {
    const child = spawn("sleep", ["60"], { stdio: "ignore" });
    extra.push(child);
    fs.writeFileSync(path.join(root, ".quay", `bogus-${n}-driver.pid`), String(child.pid), "utf8");
  }
  const bad = runCriterion(root);
  assert.equal(bad.code, 1, `a second/third live driver process ⇒ exit 1 (stderr: ${bad.stderr})`);
  assert.match(bad.stderr, /3 LIVE driver process/, `stderr reports the correct count (got: ${bad.stderr})`);

  for (const n of ["a", "b"]) fs.rmSync(path.join(root, ".quay", `bogus-${n}-driver.pid`), { force: true });
  assert.equal(runCriterion(root).code, 0, "removed ⇒ exit 0");
});

test("§6.1 — 一个 kind 的循环抛错不波及其余 kind（独立错误边界），且重启计数落在 anchor 日志里（⛔ 不静默）", async (t) => {
  const root = makeFixture("boundary", ["outer", "goal"]);
  t.after(() => cleanup(root));
  // goal 的 fake 改成「第一轮就抛」——它的进程内循环必须被 catch 住并重启，而 outer 照常转。
  const goalFile = path.join(root, "plugin", "scripts", DRIVER_KINDS.goal.driver);
  fs.writeFileSync(
    goalFile,
    `export async function main() { throw new Error("boom from the goal loop"); }\n`,
    "utf8",
  );
  assert.equal(kernel(["start", "--kind", "outer", "--root", root, "--confirm-timeout", "20"], root).status, 0, "start outer");
  assert.equal(kernel(["start", "--kind", "goal", "--root", root, "--confirm-timeout", "5"], root).status !== 0, true, "goal never becomes ready");

  const logFile = path.join(root, ".quay", "anchor.log");
  await waitFor(() => fs.existsSync(logFile) && /goal loop THREW/.test(fs.readFileSync(logFile, "utf8")), 20_000, "the goal loop's throw to be logged");
  const log = fs.readFileSync(logFile, "utf8");
  assert.match(log, /goal loop THREW after \d+ms: boom from the goal loop/, "the throw is logged with its message");
  assert.match(log, /event-loop respawn #1/, "a restart COUNT is recorded (⛔ not a silent restart)");
  // outer 的心跳仍在推进 ⇒ 一个 kind 的崩溃没有冻结其余 kind（这就是事件循环层边界买到的那部分隔离）。
  const outerCarrier = path.join(root, ".quay", "outer-round.jsonl");
  const m1 = fs.statSync(outerCarrier).mtimeMs;
  await waitFor(() => fs.statSync(outerCarrier).mtimeMs > m1, 20_000, "outer to keep beating while goal crash-loops");
});

// ── AC-184 自刷新推迟（gap-anchor-self-refresh-defer-while-inflight）──────────────────────────────────
//
// 现场：2026-12-13 窗口内 4 次 AC-184 自刷新都紧随一次 plugin/scripts 落地（间隔 20–90 秒），其中两次把
// **在飞 worker 变成孤儿**（一个任务 exited-not-landed 白跑一整次会话、另一个被记假 failed）。修法：刷新前
// 读 `.quay/worker-dispatch.json`（权威派发影子），有派发就推迟——但推迟**有界**，且「store 读不懂」⛔ 不得
// 与「确无在飞」同形。
//
// 本节的判据（逐条取假）：
//   AC2/unit  判定是纯函数：ok/空 ⇒ 不推迟；ok/非空 + cap>0 ⇒ 推迟；剩余 ≤0 ⇒ 放行；记录自带截止更早 ⇒
//             取更小者；not-evaluated（missing / unreadable / malformed）⇒ **独立取值**，⛔ 不折成空。
//   AC3/集成  同一夹具四趟：空 store → 刷新（现有行为）；非空 + 预算足 → **不**刷新（无 `restarting anchor`、
//             DEFERRED 只记一次）；非空 + 预算尽 → 放行（adoption 兜底）；store 缺失/不可解析 → 放行且
//             日志与 `anchor.json.refreshDeferred` **具名**。
//
// ⚠️ 为什么走**子进程 harness 直接 import 本 worktree 的 driver-anchor.ts**（与 driver-anchor-stop.test.mjs
//    同法）：`preferredAnchorKernel()` 优先主检出 ⇒ 经 `quay driver` 起的那条路**结构上验不到本 worktree
//    对 driver-anchor.ts 的改动**；而真实的替换 spawn 会起一个 detached anchor（测试里收不干净）⇒ 用既有
//    `selfRefresh` 缝替换自刷新的两个**副作用**，判据仍是「这一趟有没有走刷新」。

/** 推迟上限的**夹具值**（⛔ 不是产品缺省：产品值只在 drivers.yml `anchor.refresh_defer_max_ms`，
 *  本节的夹具也照生产读法从**盘上的** drivers.yml 读它，⛔ 不经任何测试专用环境变量）。 */
const DEFER_CAP_MS = 60_000;

/** 夹具的派发记录：pid 取一个结构上不存在的值 ⇒ 分类为 residue。本机制的判据是 `entries > 0`（任务 AC
 *  逐字：非空即推迟），⛔ 不依赖 /proc 里真的有一个活 worker——推迟对 residue 也成立（由预算封顶）。 */
function dispatchRecord(taskId, timeoutDeadlineMs = 0) {
  return {
    schema: "worker-dispatch-record/v1",
    taskId,
    runId: "wk-defer-fixture",
    workerPid: Number.MAX_SAFE_INTEGER,
    selectorReason: "defer fixture",
    startedAtMs: Date.now(),
    timeoutDeadlineMs,
    cmdlineFingerprint: `quay-task-worker ${taskId}`,
  };
}

/** 推迟夹具根：`.quay/` + 一个只有 drivers.yml 的 `plugin/scripts`（QUAY_PLUGIN_ROOT 指过去 ⇒
 *  `sourceWatch().state === "unwatched"` ⇒ 自刷新的**真实**两条支路都不成立，判定只来自下面注入的缝）。 */
function makeDeferRoot(tag, capMs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `anchor-defer-${tag}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "plugin", "scripts", "drivers.yml"),
    `version: 1\nanchor:\n  refresh_defer_max_ms: ${capMs}\n`,
    "utf8",
  );
  return root;
}

function writeDeferHarness(root) {
  const file = path.join(root, "defer-harness.mjs");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";
import path from "node:path";
import { runAnchor } from ${JSON.stringify(ANCHOR_SCRIPT)};

const root = process.argv[2];
const stateFile = path.join(root, ".quay", "anchor.json");
// 「刷新真的要发生」时**当趟**的读数快照：spawnReplacement 在推迟段之后、交棒之前被调用 ⇒ 它复制到的
// 就是这一趟 transition 写进 anchor.json 的 refreshDeferred（⛔ 不是下一趟的）。
const snapshot = () => {
  try { fs.copyFileSync(stateFile, path.join(root, ".quay", "refresh-state-at-spawn.json")); } catch {}
};
// ⚠️ 显式 process.exit（与 driver-anchor.ts 的直接入口同法）：停机后事件循环层可能还挂着一个
// respawn 的 setTimeout（退避下限 1s），⛔ 不让它把**夹具进程**多拖 2s（每个夹具都是独立进程）。
const code = await runAnchor({
  root,
  kinds: ["outer"],
  reconcileMs: 30,
  restartDelaySecs: 1, // 事件循环层 respawn 的退避基准（代码里下限就是 1s）
  maxReconcilePasses: 20,
  logFile: path.join(root, ".quay", "anchor.log"),
  invokeKind: async () => 0,
  selfRefresh: {
    stale: () => true,
    spawnReplacement: () => {
      snapshot();
      fs.writeFileSync(path.join(root, ".quay", "replacement-called"), String(Date.now()), "utf8");
      // 返回**本 harness 自己的 pid**：pidAlive 为真 ⇒ anchor 走既有的交棒退出路径。
      // ⛔ 不真起一个 detached 替换 anchor：本测判的是「这一趟有没有走刷新」，不是 spawn 本身。
      return { pid: process.pid, error: null };
    },
  },
});
process.exit(code);
`,
    "utf8",
  );
  return file;
}

/** 跑一趟 harness，同时轮询 `.quay/anchor.json` 收集**出现过的** refreshDeferred 结局
 *  （文件在正常退出时会被 anchor 删掉 ⇒ 不能只读结束后的盘面）。 */
function runDeferHarness(root, harnessFile) {
  return new Promise((resolve) => {
    const seen = new Map();
    const timer = setInterval(() => {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(root, ".quay", "anchor.json"), "utf8"));
        const r = j.refreshDeferred;
        if (r && typeof r.state === "string" && !seen.has(r.state)) seen.set(r.state, r);
      } catch { /* 尚未写出 / 已删除 */ }
    }, 15);
    const child = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", harnessFile, root], {
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(root, "plugin"), QUAY_ANCHOR_SHUTDOWN_GRACE_MS: "300" },
    });
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += String(d); });
    child.once("exit", (code) => {
      clearInterval(timer);
      const logFile = path.join(root, ".quay", "anchor.log");
      const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
      resolve({ code, stderr, log, seen });
    });
  });
}

const spawnStateOf = (root) =>
  JSON.parse(fs.readFileSync(path.join(root, ".quay", "refresh-state-at-spawn.json"), "utf8")).refreshDeferred;
const replacementCalled = (root) => fs.existsSync(path.join(root, ".quay", "replacement-called"));

test("AC2 — 推迟判定是纯函数：三态 store × 预算算术（含 timeoutDeadlineMs 取更小者）", () => {
  const now = 1_000_000;
  /** 一个 `readDispatchStoreClassified` 形状的读数（status ok，n 条 residue；deadline>0 时每条自带截止）。 */
  const ok = (n, deadline = 0) => ({
    status: "ok",
    fileState: "ok",
    file: "/fixture/.quay/worker-dispatch.json",
    entries: Array.from({ length: n }, (_, i) => ({
      taskId: `t${i}`,
      record: { timeoutDeadlineMs: deadline },
      state: "residue",
      schema: null,
    })),
    live: 0,
    residue: n,
  });
  // ① 读到了、确无在飞 ⇒ 现有行为（同一趟立即刷新）。
  assert.equal(decideRefreshDefer({ reading: ok(0), capMs: 5_000, deferSinceMs: null, nowMs: now }).state, "no-inflight");
  // ② 非空 + 预算足 ⇒ 推迟；窗口起点 = 本趟。
  const first = decideRefreshDefer({ reading: ok(1), capMs: 5_000, deferSinceMs: null, nowMs: now });
  assert.equal(first.state, "deferred");
  assert.equal(first.defer, true);
  assert.equal(first.remainingMs, 5_000);
  assert.equal(first.deferSinceMs, now, "推迟窗口起点 = 第一次观察到在飞的那一趟");
  // ③ 窗口起点不重置 ⇒ 剩余随墙钟递减（⛔ 不是每趟都回来 5000）。
  assert.equal(decideRefreshDefer({ reading: ok(1), capMs: 5_000, deferSinceMs: now, nowMs: now + 1_200 }).remainingMs, 3_800);
  // ④ 预算到期且条目仍在 ⇒ 放行（adoption 兜底）。⚠️ 恰好到点也算到期（不推迟）。
  assert.equal(decideRefreshDefer({ reading: ok(1), capMs: 5_000, deferSinceMs: now, nowMs: now + 5_000 }).state, "released-budget");
  // ⑤ 派发记录自带的截止时刻比 cap 更早 ⇒ 取**更小者**（记录有 deadline 时按记录走）。
  assert.equal(decideRefreshDefer({ reading: ok(1, now + 700), capMs: 5_000, deferSinceMs: now, nowMs: now }).remainingMs, 700);
  // ⑥ cap=0（或配置缺席）= 关闭推迟：有条目也不等，且⛔ **不**报成 no-inflight（「没有在飞」是假话）。
  assert.equal(decideRefreshDefer({ reading: ok(1), capMs: 0, deferSinceMs: null, nowMs: now }).state, "released-budget");
  // ⑦ store 读不懂的三种成因 ⇒ **独立取值**，⛔ 折成「空 ⇒ 立即刷新」这一条同形结论。
  for (const fileState of ["missing", "unreadable", "malformed"]) {
    const r = decideRefreshDefer({
      reading: { status: "not-evaluated", fileState, file: "/fixture/.quay/worker-dispatch.json", entries: [], live: 0, residue: 0 },
      capMs: 5_000,
      deferSinceMs: null,
      nowMs: now,
    });
    assert.equal(r.state, "store-not-evaluated", `${fileState}: 读不懂必须是一个独立取值`);
    assert.equal(r.defer, false, `${fileState}: 处置 = 继续刷新（⛔ 不改现有行为）`);
  }
});

test("AC3① — 空 store ⇒ 同一趟刷新（现有行为不变），读数 no-inflight", async (t) => {
  const root = makeDeferRoot("empty", DEFER_CAP_MS);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, ".quay", "worker-dispatch.json"), "{}\n", "utf8");
  const r = await runDeferHarness(root, writeDeferHarness(root));
  assert.equal(r.code, 0, `anchor exits cleanly (stderr: ${r.stderr})`);
  assert.ok(replacementCalled(root), "无在飞 ⇒ 刷新**立刻**发生（现有行为）");
  assert.match(r.log, /restarting anchor \(AC-184 self-refresh/, "既有刷新日志行逐字仍在");
  assert.doesNotMatch(r.log, /self-refresh DEFERRED/, "无在飞时⛔ 不打 DEFERRED");
  assert.equal(spawnStateOf(root).state, "no-inflight", "读数说清「读到了、确无在飞」");
});

test("AC3② — 有在飞派发 ⇒ 本轮推迟：无 restarting anchor、DEFERRED 只记一次、anchor.json 有读数", async (t) => {
  const root = makeDeferRoot("defer", DEFER_CAP_MS);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const rec = dispatchRecord("gap-fixture-in-flight");
  fs.writeFileSync(
    path.join(root, ".quay", "worker-dispatch.json"),
    JSON.stringify({ [rec.taskId]: rec }, null, 2),
    "utf8",
  );
  const r = await runDeferHarness(root, writeDeferHarness(root));
  assert.equal(r.code, 0, `anchor exits cleanly (stderr: ${r.stderr})`);
  assert.ok(!replacementCalled(root), "有在飞 ⇒ 本趟⛔ 不刷新（正是本任务的修法）");
  assert.doesNotMatch(r.log, /restarting anchor/, "推迟的趟⛔ 不得出现 `restarting anchor`");
  const deferredLines = r.log.split("\n").filter((l) => /AC-184 self-refresh DEFERRED/.test(l));
  assert.equal(deferredLines.length, 1, `DEFERRED 只记一次（⛔ 30ms 一趟刷屏）——实得 ${deferredLines.length} 行: ${deferredLines.join(" | ")}`);
  const reading = r.seen.get("deferred");
  assert.ok(reading, `anchor.json 必须发布 refreshDeferred=deferred（实得 ${[...r.seen.keys()].join(",")}）`);
  assert.equal(reading.fileState, "ok");
  assert.equal(reading.entries, 1, "条目数来自 store（⛔ 不是常量）");
  assert.equal(reading.capMs, DEFER_CAP_MS, "上限来自 drivers.yml（⛔ 代码里没有第二个字面量）");
  assert.ok(reading.remainingMs > 0, `推迟窗内剩余预算 > 0（实得 ${reading.remainingMs}）`);
  assert.equal(typeof reading.deferSince, "string", "窗口起点可读");
});

test("AC3③ — 预算到期且条目仍在 ⇒ 放行刷新（adoption 兜底），released-budget 有读数", async (t) => {
  const capMs = 200;
  const root = makeDeferRoot("released", capMs);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const rec = dispatchRecord("gap-fixture-budget-expiry");
  fs.writeFileSync(
    path.join(root, ".quay", "worker-dispatch.json"),
    JSON.stringify({ [rec.taskId]: rec }, null, 2),
    "utf8",
  );
  const r = await runDeferHarness(root, writeDeferHarness(root));
  assert.equal(r.code, 0, `anchor exits cleanly (stderr: ${r.stderr})`);
  assert.match(r.log, /AC-184 self-refresh DEFERRED/, "先推迟（预算未尽）");
  assert.match(r.log, /refresh deferral RELEASED/, "到期后必须留一条具名的放行行（⛔ 静默放行）");
  assert.match(r.log, /restarting anchor \(AC-184 self-refresh/, "到期 ⇒ 回到既有刷新路径");
  assert.ok(replacementCalled(root), "到期 ⇒ 刷新**真的**发生");
  const reading = spawnStateOf(root);
  assert.equal(reading.state, "released-budget");
  assert.equal(reading.capMs, capMs);
  assert.ok(reading.remainingMs <= 0, `放行时剩余预算 ≤ 0（实得 ${reading.remainingMs}）`);
});

test("AC3④ — store 缺失/不可解析 ⇒ ⛔ 不得当空静默放行：具名读数 + 日志，仍走刷新", async (t) => {
  // 两臂同一条判据，各自取假：missing（从未写过）与 malformed（写了但读不懂）在结构上是**不同成因**，
  // 读数里必须能分别认出来（硬规则 3b）。
  for (const arm of [
    { tag: "missing", fileState: "missing", write: null },
    { tag: "malformed", fileState: "malformed", write: "{ this is not json" },
  ]) {
    const root = makeDeferRoot(`unevaluated-${arm.tag}`, DEFER_CAP_MS);
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    if (arm.write !== null) fs.writeFileSync(path.join(root, ".quay", "worker-dispatch.json"), arm.write, "utf8");
    const r = await runDeferHarness(root, writeDeferHarness(root));
    assert.equal(r.code, 0, `${arm.tag}: anchor exits cleanly (stderr: ${r.stderr})`);
    assert.ok(replacementCalled(root), `${arm.tag}: 处置 = 继续刷新（⛔ 不改现有行为）`);
    assert.match(
      r.log,
      new RegExp(`dispatch store NOT EVALUATED \\(fileState=${arm.fileState}\\)`),
      `${arm.tag}: 日志必须**具名**报出读不懂的成因`,
    );
    const reading = spawnStateOf(root);
    assert.equal(reading.state, "store-not-evaluated", `${arm.tag}: 独立取值（⛔ 与 no-inflight 同形）`);
    assert.equal(reading.fileState, arm.fileState);
    assert.equal(reading.entries, null, `${arm.tag}: ⛔ 不得把「没读成」伪装成「读到 0 条」`);
  }
});

// ── AC3（gap-anchor-refresh-loses-inflight-worker-round）：停机/刷新的等待上界 = 派发记录自己的声明 ──
//
// 缺陷：kind 循环收到停机请求后，把可脱钩的在飞 worker 留给下一个循环，但**不可脱钩**的条目（机械
// fan-in 已在跑）必须由它自己等收尾。旧等待上界是写死的 `QUAY_ANCHOR_SHUTDOWN_GRACE_MS`（120s），而
// suite 是分钟级 ⇒ 宽限到点就退出，in-process 的 fan-in 结果丢失 ⇒ 下一个循环把它当孤儿重跑
// （`resumed orphan worker … step=ff/step=suite`）或把工作再派一轮。
//
// 本节判据（逐条取假）：
//   ① 纯函数三态：有声明截止 ⇒ 取 max(既有宽限, 该截止)；记录存在但无声明截止 ⇒ 等它收尾（安全上界
//      复取**既有**接管观察窗，⛔ 不新写字面量）；store 空/读不懂 ⇒ 既有宽限。
//   ② 集成：一条**无声明截止**的派发记录在盘上、kind 循环 1.5s 才收尾、宽限 300ms ⇒ anchor 必须等到
//      循环收尾（> 宽限、无 `shutdown grace … exceeded`、`loop-done` marker 落盘）。
//   ③ 正控制的另一半（改一个量就翻面）：把同一条记录的 `timeoutDeadlineMs` 设成 ~1s ⇒ anchor 在 1s
//      退出（循环仍未收尾）⇒ 证明上界**来自记录**，不是本任务另立的秒数。
//   ④ 负控制：store 为空 ⇒ 逐字回到既有宽限（300ms 退出、循环未收尾）。

/** 纯函数：三态上界。入参形状与 `readDispatchStoreClassified` 的输出一致（同 AC2 的 `ok()`）。 */
test("AC3 判据① — shutdownWaitReading 的三态：声明截止 / 无声明截止 / 空与读不懂各自独立", () => {
  const now = 1_000_000;
  const stopAt = now - 100; // 已经停了 100ms
  const graceMs = 300;
  const GRACE_DEADLINE = stopAt + graceMs; // 1_000_200
  const ok = (entries) => ({
    status: "ok", fileState: "ok", file: "/fixture/.quay/worker-dispatch.json",
    entries, live: 0, residue: entries.length,
  });
  const entry = (timeoutDeadlineMs) => ({
    taskId: "t", record: { timeoutDeadlineMs }, state: "residue", schema: null,
  });
  const call = (reading) => shutdownWaitReading({
    graceMs, reading, stopRequestedAtMs: stopAt, nowMs: now, noDeadlineFallbackMs: 60_000,
  });

  // 空 ⇒ 既有宽限（现有行为）。
  const empty = call(ok([]));
  assert.equal(empty.source, "grace");
  assert.equal(empty.deadlineMs, GRACE_DEADLINE);

  // 有声明截止且晚于宽限 ⇒ 取该截止（⛔ 不是宽限）。
  const declared = call(ok([entry(now + 5_000)]));
  assert.equal(declared.source, "dispatch-deadline");
  assert.equal(declared.deadlineMs, now + 5_000);
  assert.equal(declared.declaredDeadlineMs, now + 5_000);

  // 多条记录 ⇒ 取**最晚**的声明截止（等所有声明的工作收尾）。
  assert.equal(call(ok([entry(now + 2_000), entry(now + 9_000)])).deadlineMs, now + 9_000);

  // 记录存在但没有一条声明截止（0 = SPEC §4④ 的无超时）⇒ 等它收尾；安全上界 = 既有接管观察窗。
  const noDeadline = call(ok([entry(0), entry(0)]));
  assert.equal(noDeadline.source, "dispatch-no-deadline");
  assert.equal(noDeadline.deadlineMs, stopAt + 60_000);

  // store 读不懂 ⇒ 既有宽限，且 source 是独立取值（⛔ 与「确无在飞」同形）。
  for (const fileState of ["missing", "unreadable", "malformed"]) {
    const r = call({ status: "not-evaluated", fileState, file: "/fixture/.quay/worker-dispatch.json", entries: [], live: 0, residue: 0 });
    assert.equal(r.source, "store-not-evaluated", `${fileState}: 读不懂必须是独立取值`);
    assert.equal(r.deadlineMs, GRACE_DEADLINE, `${fileState}: 处置 = 既有宽限（⛔ 不当作无在飞、也⛔ 不当作等它收尾）`);
    assert.equal(r.entries, null, `${fileState}: ⛔ 不得把「没读成」伪装成「读到 0 条」`);
  }
});

/** 这一节的夹具根：真 `.quay/` + 只有 drivers.yml 的 plugin/scripts（与 defer 节同形）。推迟关闭
 *  （`refresh_defer_max_ms: 0`）⇒ 刷新**立刻**发生，本节要测的是刷新之后那段停机等待。 */
function makeShutdownWaitRoot(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `anchor-shutdown-wait-${tag}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "plugin", "scripts", "drivers.yml"),
    "version: 1\nanchor:\n  refresh_defer_max_ms: 0\n",
    "utf8",
  );
  return root;
}

/** 一个「kind 循环要跑 loopMs 才收尾」的 harness：刷新一旦发生，停机等待必须按盘上的派发记录决定
 *  还要不要等这个循环。`loop-done` marker 是「循环真的收尾了」的直接量（⛔ 不从退出码推）。 */
function writeShutdownWaitHarness(root, loopMs) {
  const file = path.join(root, "shutdown-wait-harness.mjs");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";
import path from "node:path";
import { runAnchor } from ${JSON.stringify(ANCHOR_SCRIPT)};

const root = process.argv[2];
const loopMs = Number(process.argv[3]);
const code = await runAnchor({
  root,
  kinds: ["outer"],
  reconcileMs: 30,
  restartDelaySecs: 1,
  maxReconcilePasses: null,
  logFile: path.join(root, ".quay", "anchor.log"),
  // 停机不可逆 ⇒ 这条 invoke 的收尾就是「不可脱钩的在飞工作」的替身：它不理会停机请求，
  // 只能等它自己 resolve。
  // 它同时落两份载体（与真实 worker 循环同形）：round 记录声明「本条目不可脱钩（机械 fan-in 已在跑）」；
  // 收尾时写**这一条尝试**的 outcome（completed）。于是「刷新是否吃掉一整轮」可按 AC3 的原文判：
  // round 载体的 undetachable_workers + outcome 里 0 条 "resumed orphan worker"、该 task 恰好 1 条 outcome。
  invokeKind: async () => {
    const task = ${JSON.stringify("gap-shutdown-wait-fan-in")};
    fs.appendFileSync(
      path.join(root, ".quay", "worker-round.jsonl"),
      JSON.stringify({ ts: new Date().toISOString(), round: 1, run_id: "anchor-shutdown-wait-fixture", in_flight: 1, undetachable_workers: [task], detached_workers: [] }) + "\\n",
      "utf8",
    );
    await new Promise((r) => setTimeout(r, loopMs));
    fs.writeFileSync(path.join(root, ".quay", "loop-done"), String(Date.now()), "utf8");
    fs.appendFileSync(
      path.join(root, ".quay", "worker-outcome.jsonl"),
      JSON.stringify({ ts: new Date().toISOString(), task, final_state: "completed", failure_reason: null, mechanical_fan_in: { step: "ff", outcome: "landed" } }) + "\\n",
      "utf8",
    );
    return 0;
  },
  selfRefresh: {
    stale: () => true,
    spawnReplacement: () => ({ pid: process.pid, error: null }),
  },
});
process.exit(code);
`,
    "utf8",
  );
  return file;
}

/** 跑 harness：返回退出码、日志、耗时与「循环是否真的收尾」。 */
function runShutdownWaitHarness(root, loopMs, graceMs) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", writeShutdownWaitHarness(root, loopMs), root, String(loopMs)],
      {
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          ...process.env,
          QUAY_PLUGIN_ROOT: path.join(root, "plugin"),
          QUAY_ANCHOR_SHUTDOWN_GRACE_MS: String(graceMs),
        },
      },
    );
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += String(d); });
    child.once("exit", (code) => {
      const logFile = path.join(root, ".quay", "anchor.log");
      const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
      resolve({
        code,
        stderr,
        log,
        elapsedMs: Date.now() - t0,
        loopDone: fs.existsSync(path.join(root, ".quay", "loop-done")),
      });
    });
  });
}

/** 写一条派发记录（本节的判据载体）。`timeoutDeadlineMs: 0` = 记录自己声明「无超时」。 */
function writeShutdownWaitDispatchRecord(root, taskId, timeoutDeadlineMs) {
  fs.writeFileSync(
    path.join(root, ".quay", "worker-dispatch.json"),
    JSON.stringify({
      [taskId]: {
        schema: "worker-dispatch-record/v1",
        taskId,
        runId: "wk-shutdown-wait-fixture",
        workerPid: Number.MAX_SAFE_INTEGER,
        selectorReason: "shutdown wait fixture",
        startedAtMs: Date.now(),
        timeoutDeadlineMs,
        cmdlineFingerprint: `quay-task-worker ${taskId}`,
      },
    }, null, 2),
    "utf8",
  );
}

test("AC3 判据② — 派发记录无声明截止 ⇒ 刷新后的停机等循环收尾（⛔ 不再 300ms 就 exiting anyway）", async (t) => {
  const root = makeShutdownWaitRoot("no-deadline");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeShutdownWaitDispatchRecord(root, "gap-shutdown-wait-fan-in", 0);
  const loopMs = 1_500;
  const graceMs = 300;
  const r = await runShutdownWaitHarness(root, loopMs, graceMs);
  assert.equal(r.code, 0, `anchor exits cleanly (stderr: ${r.stderr})`);
  assert.match(
    r.log,
    /shutdown wait extended beyond the 300ms grace — source=dispatch-no-deadline/,
    `必须留一条具名的延长等待读数（⛔ 静默等）:\n${r.log.slice(-1500)}`,
  );
  assert.doesNotMatch(
    r.log,
    /shutdown grace 300ms exceeded/,
    `记录声明「无超时」⇒ ⛔ 不得按 300ms 宽限截断（这正是本任务修的形态）:\n${r.log.slice(-1500)}`,
  );
  assert.equal(r.loopDone, true, "the slow loop really finished (its marker landed) — the anchor waited for it");
  assert.ok(r.elapsedMs >= loopMs, `exit took at least the loop's own ${loopMs}ms (got ${r.elapsedMs}ms)`);

  // AC3 的原文判据：读 round 载体（该条目确实不可脱钩）且 outcome 里 0 条 `resumed orphan worker … step=ff`
  // / `step=suite`，该 task 的 worker 轮数不增（恰好这一条尝试的 1 条 outcome）。
  const readJsonl = (name) => {
    const file = path.join(root, ".quay", name);
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((l) => {
      try { return [JSON.parse(l)]; } catch { return []; }
    });
  };
  const rounds = readJsonl("worker-round.jsonl");
  assert.ok(
    rounds.some((x) => Array.isArray(x.undetachable_workers) && x.undetachable_workers.includes("gap-shutdown-wait-fan-in")),
    "the round carrier records the entry as undetachable (a mechanical fan-in already running)",
  );
  const outcomes = readJsonl("worker-outcome.jsonl");
  const resumed = outcomes.filter((o) => /resumed orphan worker/.test(String(o.failure_reason ?? "")));
  assert.equal(resumed.length, 0, `⛔ 0 "resumed orphan worker" records (got ${resumed.length})`);
  assert.equal(
    outcomes.filter((o) => o.task === "gap-shutdown-wait-fan-in").length,
    1,
    "the task's worker round count did not increase: exactly the one attempt's outcome, no re-dispatch",
  );
});

test("AC3 判据③ — 同一场景把记录的 timeoutDeadlineMs 设成 ~1s ⇒ 上界来自记录（1s 后退出，循环仍未收尾）", async (t) => {
  const root = makeShutdownWaitRoot("declared-deadline");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeShutdownWaitDispatchRecord(root, "gap-shutdown-wait-fan-in", Date.now() + 1_000);
  const loopMs = 8_000; // 远长于声明截止；anchor 必须在它收尾前退出
  const graceMs = 300;
  const r = await runShutdownWaitHarness(root, loopMs, graceMs);
  assert.equal(r.code, 0, `anchor exits cleanly (stderr: ${r.stderr})`);
  assert.match(
    r.log,
    /shutdown wait extended beyond the 300ms grace — source=dispatch-deadline, .*declared deadline=/,
    `延长的成因必须是记录自己声明的截止（⛔ 另一个写死的秒数）:\n${r.log.slice(-1500)}`,
  );
  assert.match(r.log, /shutdown grace 300ms exceeded/, "到了声明截止 ⇒ 回到既有的「退出并留痕」路径");
  assert.equal(r.loopDone, false, "the loop had NOT finished when the anchor gave up (the record's deadline is the bound)");
  assert.ok(r.elapsedMs >= 900, `waited at least the declared deadline (got ${r.elapsedMs}ms)`);
  assert.ok(r.elapsedMs < loopMs, `gave up before the ${loopMs}ms loop finished (got ${r.elapsedMs}ms)`);
});

test("AC3 判据④ — 负控制：store 为空 ⇒ 逐字回到既有宽限（300ms 退出，循环仍未收尾）", async (t) => {
  const root = makeShutdownWaitRoot("empty-store");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, ".quay", "worker-dispatch.json"), "{}\n", "utf8");
  const loopMs = 8_000;
  const graceMs = 300;
  const r = await runShutdownWaitHarness(root, loopMs, graceMs);
  assert.equal(r.code, 0, `anchor exits cleanly (stderr: ${r.stderr})`);
  assert.doesNotMatch(r.log, /shutdown wait extended/, "无在飞派发 ⇒ ⛔ 不得延长等待");
  assert.match(r.log, /shutdown grace 300ms exceeded/, "逐字回到既有行为");
  assert.equal(r.loopDone, false, "the loop was still running when the anchor exited (unchanged behavior)");
});
