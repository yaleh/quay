#!/usr/bin/env node
// run-counterfactual.mjs — R6 隔离反事实配对的【执行端】（GOAL-933 / AC-1119 / task gap-progress-path-counterfactual-experiment）。
//
// 回答的问题：对**预注册**且**可重建**的事件子集，在隔离的历史副本里，「候选计划动作」与「对照动作」
// 是否能产生该事件缺失的那件证据——并且两组的起始状态确实是同一个、消费者读数确实是那一次运行的原始输出、
// 停止与清理由可核收据承担、改变计划后的下游结果**没有被**冒充成原事件的结果？
//
// 分工（⛔ 不重复造判据，与 R0–R5 同一口径）：
//   · 验收态（PASS / RED / NOT-EVALUATED）只由冻结的 `check.mjs --claim counterfactual` 产出。
//     本文件**从不**产出验收态，也不写任何 status/verdict/pass 字段（checker 的自报守卫会具名拒绝）。
//   · 配对的声明面（动作 / 对照 / 消费者 argv / 停止规则 / 不可执行判据）只存在于
//     `counterfactual-preregistration.json`，本文件**只读**它；记录以 path-sha256 绑回那个文件，
//     于是「跑完之后再改预注册」是可检测的（hash 当场对不上）。
//   · 语料只读 `corpus.jsonl`（候选唯一允许的输入载体），并对 `split!=="dev"` 的事件拒绝生成配对。
//
// 三条边界是【机制】而不是叮嘱：
//   ① 起始状态同源：`shared_start.state_digest = sha256(commit + tree oid)`，由 git 对象定义；
//      沙箱建好后**再量一次** `HEAD^{tree}` 与声明比对，不一致即中止（⛔ 不靠「我用了同一个变量」）。
//   ② 无生产写：所有消费者都以 `--require counterfactual-write-trap.cjs` 启动，写受保护根即被拒绝并留痕；
//      探针没加载（日志里没有 loaded 标记）⇒ 该次运行记 not-evaluable，⛔ 不记成「零写入」。
//   ③ 无活跃 driver：/proc 扫描「挂在这个沙箱上的驱动进程」并量出沙箱**没有** `.quay/config.yml`
//      （结构上不是一个可被驱动的 workspace）；量不出来 ⇒ 拒绝执行（未评估 ≠ 通过）。
//
// 用法：
//   node experiments/progress-path-repair/run-counterfactual.mjs --preflight [--json]
//       只读预检：预注册可读性 / 语料覆盖 / 起始状态可解析 / 与协议的字段契约。不建沙箱、不写盘。
//   node experiments/progress-path-repair/run-counterfactual.mjs --run [--only <pair_id>] [--json]
//       真正执行可执行子集（一组 = 两个沙箱），写 `counterfactual-raw/<pair_id>/<role>/…` 与
//       `counterfactual-records.jsonl`。
//   node experiments/progress-path-repair/run-counterfactual.mjs --plan [--json]
//       把将要执行/将被记为 not-evaluable 的清单打印出来（不写盘、不执行）。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { readCorpus } from "./policies.mjs";
import { sha256, stableStringify } from "./check.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CARRIER_ROOT = HERE;
export const REPO_ROOT = path.resolve(HERE, "..", "..");

export const TASK_ID = "gap-progress-path-counterfactual-experiment";
export const PREREGISTRATION_REL = "experiments/progress-path-repair/counterfactual-preregistration.json";
export const PREREGISTRATION_FILE = path.join(REPO_ROOT, PREREGISTRATION_REL);
export const RECORDS_REL = "experiments/progress-path-repair/counterfactual-records.jsonl";
export const RAW_DIR_REL = "experiments/progress-path-repair/counterfactual-raw";
export const TRAP_REL = "experiments/progress-path-repair/counterfactual-write-trap.cjs";
export const CORPUS_REL = "experiments/progress-path-repair/corpus.jsonl";

export const GENERATOR_ID = `worker:${TASK_ID}`;
export const RUNNER_VERSION = "counterfactual-runner-v1";
export const START_DIGEST_PREFIX = "pp-cf-start-v1";

const DRIVER_TOKENS = ["driver-runtime.ts", "worker-driver.ts", "promotion-driver.ts", "quay-driver.ts", "goal-driver.ts", "meta-driver.ts"];
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";
const iso = (ms) => new Date(ms).toISOString();

export class CounterfactualError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

// ── ① 预注册：只读、可核、跑完再改就当场对不上 ────────────────────────────────────────────────

/**
 * 读预注册。返回 {state:"ok"|"missing"|"invalid", doc?, bytes?, sha256?, reason?}。
 * ⛔ 不填默认值：缺一个必需键就是 invalid（硬规则 6 —— 缺值 = 未查，不是「为假」）。
 */
export function loadPreregistration(file = PREREGISTRATION_FILE) {
  let bytes;
  try {
    bytes = fs.readFileSync(file);
  } catch (e) {
    return { state: "missing", reason: `${file}: ${e.code || e.message}` };
  }
  let doc;
  try {
    doc = JSON.parse(bytes.toString("utf8"));
  } catch (e) {
    return { state: "invalid", reason: `${file}: ${e.message}` };
  }
  if (!isObj(doc)) return { state: "invalid", reason: `${file}: not an object` };
  if (doc.frozen !== true) return { state: "invalid", reason: `${file}: frozen!==true — 未冻结的预注册不能作为配对动作面的正本` };
  if (!Array.isArray(doc.pairs) || doc.pairs.length === 0) return { state: "invalid", reason: `${file}: pairs[] 为空` };
  const seen = new Set();
  for (const [i, p] of doc.pairs.entries()) {
    if (!isObj(p)) return { state: "invalid", reason: `${file}: pairs[${i}] not an object` };
    for (const k of ["pair_id", "origin_event_id", "origin_event_commit", "origin_event_tree", "missing_item", "preregistered_at", "executable"]) {
      if (!(k in p)) return { state: "invalid", reason: `${file}: pairs[${i}] lacks ${k}` };
    }
    if (seen.has(p.pair_id)) return { state: "invalid", reason: `${file}: duplicate pair_id ${p.pair_id}` };
    seen.add(p.pair_id);
    if (typeof p.executable !== "boolean") return { state: "invalid", reason: `${file}: pairs[${i}].executable must be boolean` };
    if (p.executable === false) {
      const ne = p.not_evaluable;
      if (!isObj(ne) || !isNonEmptyString(ne.reason)) {
        return { state: "invalid", reason: `${file}: pairs[${i}] 声明不可执行却没有 not_evaluable.reason（缺值不是「为假」）` };
      }
    } else {
      for (const role of ["action", "control"]) {
        const m = p[role];
        if (!isObj(m) || !isNonEmptyString(m.id) || !Array.isArray(m.delivers)) {
          return { state: "invalid", reason: `${file}: pairs[${i}].${role} 需要 id + delivers[]` };
        }
      }
      if (!Array.isArray(doc.consumers) || doc.consumers.length === 0) {
        return { state: "invalid", reason: `${file}: 可执行配对需要全局 consumers[]` };
      }
      for (const c of doc.consumers) {
        if (!isObj(c) || !isNonEmptyString(c.id) || !Array.isArray(c.args)) {
          return { state: "invalid", reason: `${file}: consumers[] 需要 id + args[]` };
        }
      }
    }
  }
  return { state: "ok", doc, bytes, sha256: sha256(bytes), file };
}

/** 某一配对在预注册文件里的规范形态摘要：事后改一个字符就换 digest。 */
export function preregistrationDigest(prereg, pairId) {
  const pair = (prereg?.doc?.pairs || []).find((p) => p.pair_id === pairId);
  if (!pair) return null;
  return sha256(Buffer.from(stableStringify(pair), "utf8"));
}

// ── ② 起始状态：由 git 对象定义，沙箱建好后重量一次 ─────────────────────────────────────────────

export function git(repoRoot, args, opts = {}) {
  return execFileSync("git", ["-C", repoRoot, ...args], {
    encoding: opts.encoding === undefined ? "utf8" : opts.encoding,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/**
 * 起始状态摘要。`state_digest = sha256("pp-cf-start-v1\n<commit>\n<tree>\n")`。
 * 用 tree oid 而不是「工作区文件清单」：tree 是 git 对象，换一台机器、换一个 clone 都得到同一棵树。
 */
export function startStateDigest(repoRoot, commit) {
  if (!isNonEmptyString(commit)) return { state: "invalid", reason: "commit required" };
  let commitSha;
  let treeOid;
  try {
    commitSha = String(git(repoRoot, ["rev-parse", "--verify", `${commit}^{commit}`])).trim();
    treeOid = String(git(repoRoot, ["rev-parse", "--verify", `${commit}^{tree}`])).trim();
  } catch (e) {
    return { state: "not-evaluable", reason: `cannot resolve ${commit}: ${String(e.stderr || e.message).trim()}` };
  }
  const digest = sha256(Buffer.from(`${START_DIGEST_PREFIX}\n${commitSha}\n${treeOid}\n`, "utf8"));
  return { state: "ok", commit: commitSha, tree_oid: treeOid, state_digest: digest };
}

/** 主检出（受保护的生产根）：git common dir 的父目录，与 cwd/工作树无关。 */
export function mainCheckoutRoot(repoRoot) {
  try {
    const common = String(git(repoRoot, ["rev-parse", "--path-format=absolute", "--git-common-dir"])).trim();
    return path.dirname(common);
  } catch {
    return null;
  }
}

// ── ③ 隔离：活跃 driver 扫描 + 沙箱类型测量 ───────────────────────────────────────────────────

export function readCmdline(procRoot, pid) {
  try {
    return fs.readFileSync(path.join(procRoot, String(pid), "cmdline"));
  } catch {
    return null;
  }
}

export function readCwd(procRoot, pid) {
  try {
    return fs.readlinkSync(path.join(procRoot, String(pid), "cwd"));
  } catch {
    return null;
  }
}

function within(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * 扫 /proc 找「驱动进程」，并回答**它挂在哪个根上**。
 *
 * 判据（不是关键词命中就完）：进程 argv 里出现驱动脚本名 ⇒ 它是一次驱动运行；它的根取 `--root <p>`，
 * 没有 `--root` 就取 `cwd`。只有根落在给定路径内，才算「挂在这个路径上」。
 *
 * 返回 {state:"measured"|"unmeasurable", scanned, unreadable, processes[], attached:[], unreadable_pids:[]}。
 * ⛔ 扫不动（/proc 不可读）时返回 unmeasurable，**不返回 0**——0 与「没扫」必须不同形（硬规则 3b）。
 */
export function scanDriverProcesses({ procRoot = "/proc", attachedTo = null, excludePids = [] } = {}) {
  let entries;
  try {
    entries = fs.readdirSync(procRoot);
  } catch (e) {
    // ⛔ 这里**不返回** attached: []：一个「扫不动」的结果若带着空清单，就与「扫过、一个都没有」同形了。
    return { state: "unmeasurable", reason: `${procRoot}: ${e.code || e.message}`, scanned: 0, unreadable: 0, processes: [] };
  }
  const skip = new Set(excludePids.map(Number));
  const processes = [];
  const unreadable = [];
  let scanned = 0;
  for (const name of entries) {
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    if (skip.has(pid)) continue;
    const buf = readCmdline(procRoot, name);
    if (buf === null) {
      unreadable.push(pid);
      continue;
    }
    scanned += 1;
    const argv = buf.toString("utf8").split("\0").filter((s) => s !== "");
    const token = DRIVER_TOKENS.find((t) => argv.some((a) => a.includes(t)));
    if (!token) continue;
    const rootIdx = argv.indexOf("--root");
    const rootArg = rootIdx >= 0 && rootIdx + 1 < argv.length ? argv[rootIdx + 1] : null;
    const cwd = readCwd(procRoot, name);
    processes.push({ pid, token, root_arg: rootArg, cwd });
  }
  const attached = processes.filter((p) => {
    if (!isNonEmptyString(attachedTo)) return false;
    for (const candidate of [p.root_arg, p.cwd]) {
      if (isNonEmptyString(candidate) && within(attachedTo, candidate)) return true;
    }
    return false;
  });
  if (scanned === 0 && unreadable.length > 0) {
    return { state: "unmeasurable", reason: "没有任何进程的 cmdline 可读", scanned, unreadable: unreadable.length, processes: [] };
  }
  return {
    state: "measured",
    scanned,
    unreadable: unreadable.length,
    unreadable_pids: unreadable.slice(0, 20),
    processes: processes.map((p) => ({ pid: p.pid, token: p.token, root_arg: p.root_arg })),
    attached: attached.map((p) => ({ pid: p.pid, token: p.token, root_arg: p.root_arg, cwd: p.cwd })),
  };
}

/**
 * 沙箱的隔离读数（每次消费者运行前量一次）。
 *  `driver_active` = 挂在**这个沙箱**上的驱动进程数 > 0。⛔ 它不问「整台机器上有没有 driver」——
 *  那台机器上的 driver 属于别的任务，把它们算进来既不可控也不归因（读数单独记 production_driver_processes）。
 *  `sandbox_workspace_config_present` = 沙箱里有没有 `.quay/config.yml`：没有 ⇒ 它不是一个可被驱动的 workspace。
 */
export function measureIsolation({ sandboxPath, repoRoot, procRoot = "/proc", excludePids = [] }) {
  const scan = scanDriverProcesses({ procRoot, attachedTo: sandboxPath, excludePids });
  if (scan.state !== "measured") {
    return { state: "not-evaluable", reason: scan.reason, scan };
  }
  const prodRoot = mainCheckoutRoot(repoRoot);
  const prodScan = prodRoot ? scanDriverProcesses({ procRoot, attachedTo: prodRoot, excludePids }) : { state: "unmeasurable", attached: [] };
  const configPresent = fs.existsSync(path.join(sandboxPath, ".quay", "config.yml"));
  return {
    state: "measured",
    driver_active: scan.attached.length > 0,
    sandbox_driver_processes: scan.attached,
    scanned_processes: scan.scanned,
    unreadable_processes: scan.unreadable,
    sandbox_workspace_config_present: configPresent,
    production_driver_processes: prodScan.state === "measured" ? prodScan.attached.length : null,
    production_driver_scan_state: prodScan.state,
  };
}

// ── ④ 沙箱生命周期（discardable worktree + 可核清理收据）──────────────────────────────────────

export function resolveSandboxRoot(root) {
  const base = path.resolve(root || path.join(os.tmpdir(), "pp-cf-sandboxes"));
  if (within(REPO_ROOT, base)) {
    throw new CounterfactualError("SANDBOX-ROOT-INSIDE-REPO", `${base} 在 repoRoot 内 —— 历史副本必须建在仓库之外`);
  }
  return base;
}

/** 建一个历史副本 worktree。返回 {state, sandbox} 或抛 CounterfactualError（具名、非静默）。 */
export function createCounterfactualSandbox({ repoRoot = REPO_ROOT, commit, sandboxRoot, label }) {
  const base = resolveSandboxRoot(sandboxRoot);
  fs.mkdirSync(base, { recursive: true });
  const slug = `${label}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const dir = path.join(base, slug);
  if (fs.existsSync(dir)) throw new CounterfactualError("SANDBOX-PATH-EXISTS", dir);
  try {
    git(repoRoot, ["worktree", "add", "--detach", dir, commit]);
  } catch (e) {
    return { state: "failed", reason: `git worktree add failed: ${String(e.stderr || e.message).trim()}` };
  }
  const measured = startStateDigest(repoRoot, commit);
  let headTree = null;
  try {
    headTree = String(git(dir, ["rev-parse", "HEAD^{tree}"])).trim();
  } catch {
    headTree = null;
  }
  return {
    state: "ok",
    sandbox: {
      workspace_id: `cfws-${slug}`,
      path: dir,
      commit,
      created_at: iso(Date.now()),
      declared_tree_oid: measured.state === "ok" ? measured.tree_oid : null,
      measured_tree_oid: headTree,
      tree_matches_declared: measured.state === "ok" && headTree === measured.tree_oid,
      disposable: true,
      outside_repo: !within(repoRoot, dir),
    },
  };
}

/** 强制移除沙箱并落收据（收据内容本身就是「停止 + 清理」两件事的可核形态）。 */
export function destroyCounterfactualSandbox({ repoRoot = REPO_ROOT, sandbox, stop = null, trap = null, isolation = null }) {
  const entries = [];
  const walk = (d) => {
    let dirents;
    try {
      dirents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of dirents) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs);
      else entries.push(path.relative(sandbox.path, abs));
    }
  };
  if (fs.existsSync(sandbox.path)) walk(sandbox.path);
  let removedBy = "git worktree remove --force";
  try {
    git(repoRoot, ["worktree", "remove", "--force", sandbox.path]);
  } catch {
    removedBy = "rm -rf (git worktree remove failed)";
  }
  if (fs.existsSync(sandbox.path)) {
    fs.rmSync(sandbox.path, { recursive: true, force: true });
    removedBy = "rm -rf (git worktree remove left the directory)";
  }
  let pruned = false;
  try {
    git(repoRoot, ["worktree", "prune"]);
    pruned = true;
  } catch {
    pruned = false;
  }
  const attachedAfter = scanDriverProcesses({ attachedTo: sandbox.path });
  return {
    workspace_id: sandbox.workspace_id,
    sandbox_path: sandbox.path,
    commit: sandbox.commit,
    tree_oid: sandbox.measured_tree_oid,
    removed: !fs.existsSync(sandbox.path),
    removed_at: iso(Date.now()),
    removed_by: removedBy,
    worktree_pruned: pruned,
    entries_removed: entries.length,
    processes_attached_after: attachedAfter.state === "measured" ? attachedAfter.attached.length : null,
    processes_scan_state: attachedAfter.state,
    stop: stop || { rule: null, triggered: false },
    trap: trap || null,
    isolation: isolation || null,
  };
}

// ── ⑤ 消费者执行（冻结 argv + 写探针 + 停止规则）──────────────────────────────────────────────

/**
 * 跑一个消费者。**所有**结果都从子进程的实际输出/退出码/探针日志里量出来。
 * 返回 {reading, verdict_class, production_write_attempts, stop, trap_loaded}。
 */
export function runConsumer({
  sandbox,
  spec,
  guardedRoots,
  trapLogPath,
  maxWallMs = 180000,
  maxStdoutBytes = 1024 * 1024,
  env = {},
  now = () => Date.now(),
}) {
  const trapAbs = path.join(REPO_ROOT, TRAP_REL);
  const nodeOptions = `--require ${trapAbs}`;
  const childEnv = {
    PATH: process.env.PATH || "/usr/bin:/bin",
    HOME: process.env.HOME || os.tmpdir(),
    LANG: process.env.LANG || "C.UTF-8",
    TZ: process.env.TZ || "UTC",
    PP_CF_TRAP_LOG: trapLogPath,
    PP_CF_GUARDED_ROOTS: JSON.stringify(guardedRoots),
    NODE_OPTIONS: nodeOptions,
    ...env,
  };
  try {
    fs.writeFileSync(trapLogPath, "", "utf8");
  } catch (e) {
    return { state: "not-evaluable", reason: `trap log unwritable: ${e.code || e.message}` };
  }
  const startedAt = now();
  const res = spawnSync("node", spec.args, {
    cwd: sandbox,
    env: childEnv,
    timeout: maxWallMs,
    maxBuffer: Math.max(maxStdoutBytes, 1024 * 1024) * 4,
    encoding: "buffer",
  });
  const finishedAt = now();
  const stdoutRaw = res.stdout ? res.stdout.toString("utf8") : "";
  const stderrRaw = res.stderr ? res.stderr.toString("utf8") : "";
  const stdoutTruncated = Buffer.byteLength(stdoutRaw) > maxStdoutBytes;

  let trapFacts = [];
  try {
    trapFacts = fs
      .readFileSync(trapLogPath, "utf8")
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((l) => JSON.parse(l));
  } catch {
    trapFacts = [];
  }
  const trapLoaded = trapFacts.some((f) => f.fact === "loaded");
  const refused = trapFacts.filter((f) => f.fact === "refused").map((f) => ({ op: f.op, target: f.target, root: f.root }));

  const exitCode = typeof res.status === "number" ? res.status : null;
  const timedOut = res.error && res.error.code === "ETIMEDOUT";
  const stop = timedOut
    ? { rule: "max_wall_ms", triggered: true, at: iso(finishedAt), detail: `kill after ${maxWallMs}ms` }
    : stdoutTruncated
      ? { rule: "max_stdout_bytes", triggered: true, at: iso(finishedAt), detail: `${Buffer.byteLength(stdoutRaw)} > ${maxStdoutBytes}` }
      : { rule: null, triggered: false };

  let payload = null;
  let payloadParseError = null;
  try {
    payload = JSON.parse(stdoutRaw);
  } catch (e) {
    payloadParseError = e.message;
  }

  // verdict_class 是【重算】出来的分类，不是消费者自报：三态判定要求「进程真的跑完了 + stdout 是可解析的
  // checker 载荷 + exit 落在三态词表 0/1/3」三者同时成立。少任意一条都不是一次判定。
  let verdictClass = "other";
  if (refused.length > 0) verdictClass = "production-write-refused";
  else if (/ERR_MODULE_NOT_FOUND|Cannot find module/.test(stderrRaw)) verdictClass = "consumer-unavailable";
  else if (exitCode !== null && [0, 1, 3].includes(exitCode) && isObj(payload) && isNonEmptyString(payload.claim)) verdictClass = "three-state-verdict";
  else if (timedOut) verdictClass = "stopped";

  const reading = {
    consumer_id: spec.id,
    argv: ["node", ...spec.args],
    cwd: sandbox,
    started_at: iso(startedAt),
    finished_at: iso(finishedAt),
    wall_ms: finishedAt - startedAt,
    exit_code: exitCode,
    signal: res.signal || null,
    verdict_class: verdictClass,
    verdict_basis:
      "exit_code ∈ {0,1,3} ∧ stdout 是 checker 载荷（带 claim 字段）⇒ 三态判定；stderr 命中 ERR_MODULE_NOT_FOUND ⇒ 消费者没被加载；探针拒绝记录非空 ⇒ 越界写",
    payload,
    payload_parse_error: payloadParseError,
    stdout_truncated: stdoutTruncated,
    stdout_head: stdoutRaw.slice(0, 4000),
    stdout_sha256: sha256(Buffer.from(stdoutRaw, "utf8")),
    stderr_head: stderrRaw.slice(0, 4000),
    stop,
    trap_loaded: trapLoaded,
    production_write_attempts: refused,
  };
  return {
    state: trapLoaded ? "ok" : "not-evaluable",
    reason: trapLoaded ? null : "写探针没有被加载（日志里没有 loaded 标记）⇒ 这次运行无法声称「零生产写入」",
    reading,
    verdict_class: verdictClass,
    production_write_attempts: refused,
    stop,
    trap_loaded: trapLoaded,
  };
}

// ── ⑥ 配对执行 ────────────────────────────────────────────────────────────────────────────────

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return sha256(fs.readFileSync(file));
}

/** 把预注册里声明的交付物从 `<commit>:<path>` 原样取进沙箱（二进制安全），返回逐条 sha256。 */
export function deliverIntoSandbox({ repoRoot, sandboxPath, commit, paths }) {
  const applied = [];
  for (const rel of paths) {
    let bytes;
    try {
      bytes = git(repoRoot, ["show", `${commit}:${rel}`], { encoding: "buffer" });
    } catch (e) {
      return { state: "failed", reason: `git show ${commit}:${rel} — ${String(e.stderr || e.message).trim()}`, applied };
    }
    const dest = path.join(sandboxPath, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
    applied.push({ path: rel, from_commit: commit, sha256: sha256(bytes), bytes: bytes.length });
  }
  return { state: "ok", applied };
}

/**
 * 执行一个可执行配对的**一臂**（action 或 control）：建沙箱 → 量隔离 → 交付 → 跑冻结消费者 → 清理 + 收据。
 * 返回 {state:"ok"|"aborted", member?, reasons}。⛔ 任何「量不出来」都中止，不填默认值。
 */
export function executeArm({
  entry,
  role,
  repoRoot,
  prereg,
  deliverFromCommit,
  sandboxRoot,
  rawDir,
  procRoot = "/proc",
  guardedRoots,
  maxWallMs,
  maxStdoutBytes,
  trapLogRoot = os.tmpdir(),
  now = () => Date.now(),
}) {
  const arm = entry[role];
  const shared = startStateDigest(repoRoot, entry.origin_event_commit);
  // 中止也必须**留下一个具名成员**：一个「没有成员」的配对会让记录的形状本身失真
  // （硬规则 3b：读不懂/没跑成不得与「跑过且干净」同形，也不得伪装成「配对不成立」之外的东西）。
  const abortedBeforeSandbox = (reason) => ({
    state: "aborted",
    reasons: [reason],
    shared,
    member: {
      role,
      status: "not-evaluable",
      plan_action_id: arm?.id || null,
      start_digest: shared.state === "ok" ? shared.state_digest : null,
      consumer_readings: [],
      cleanup_receipt: null,
      stop: { rule: null, triggered: false },
      isolation: { measured: false, reason: "沙箱未建立，隔离未被测量" },
      not_evaluable_reason: reason,
    },
  });
  if (shared.state !== "ok") return abortedBeforeSandbox(`START-STATE-NOT-EVALUABLE: ${shared.reason}`);

  const created = createCounterfactualSandbox({
    repoRoot,
    commit: entry.origin_event_commit,
    sandboxRoot,
    label: `${entry.pair_id}-${role}`.replace(/[^a-zA-Z0-9._-]/g, "-"),
  });
  if (created.state !== "ok") return abortedBeforeSandbox(`SANDBOX-CREATE-FAILED: ${created.reason}`);
  const sandbox = created.sandbox;
  // 探针日志必须落在受保护根**之外**：探针自己写日志的那一次写不能把自己判成越界。
  fs.mkdirSync(path.resolve(trapLogRoot), { recursive: true });

  const armRawDir = path.join(rawDir, entry.pair_id, role);
  fs.mkdirSync(armRawDir, { recursive: true });
  const readings = [];
  const reasons = [];
  let isolation = null;
  let stop = { rule: null, triggered: false };
  let trapSummary = null;

  try {
    if (!sandbox.tree_matches_declared) {
      reasons.push(`START-DIGEST-MISMATCH: 沙箱 tree=${sandbox.measured_tree_oid} 声明 tree=${sandbox.declared_tree_oid}`);
    }
    isolation = measureIsolation({ sandboxPath: sandbox.path, repoRoot, procRoot, excludePids: [process.pid] });
    if (isolation.state !== "measured") {
      reasons.push(`ISOLATION-NOT-MEASURABLE: ${isolation.reason}`);
    } else if (isolation.driver_active) {
      reasons.push(`DRIVER-ATTACHED-TO-SANDBOX: ${isolation.sandbox_driver_processes.length} process(es)`);
      stop = { rule: "on_driver_attached", triggered: true, at: iso(now()) };
    }

    if (reasons.length === 0) {
      const delivered = deliverIntoSandbox({
        repoRoot,
        sandboxPath: sandbox.path,
        commit: deliverFromCommit,
        paths: arm.delivers,
      });
      if (delivered.state !== "ok") reasons.push(`DELIVERY-FAILED: ${delivered.reason}`);
      const delivery = { from_commit: deliverFromCommit, applied: delivered.applied };

      if (reasons.length === 0) {
        const allAttempts = [];
        for (const [i, spec] of prereg.doc.consumers.entries()) {
          const slug = spec.id.replace(/[^a-zA-Z0-9._-]/g, "-");
          // 子进程写日志到受保护根之外；跑完由**执行端**（不是探针）把它复制进 raw 目录留档。
          const trapLogPath = path.join(path.resolve(trapLogRoot), `cf-trap-${process.pid}-${i + 1}-${slug}.jsonl`);
          const run = runConsumer({
            sandbox: sandbox.path,
            spec,
            guardedRoots,
            trapLogPath,
            maxWallMs,
            maxStdoutBytes,
            now,
          });
          if (fs.existsSync(trapLogPath)) {
            fs.copyFileSync(trapLogPath, path.join(armRawDir, `trap-${i + 1}-${slug}.jsonl`));
            fs.rmSync(trapLogPath, { force: true });
          }
          if (run.state !== "ok") reasons.push(`CONSUMER-NOT-EVALUABLE: ${spec.id}: ${run.reason}`);
          const readingFile = path.join(armRawDir, `consumer-${i + 1}-${slug}.json`);
          const reading = { ...run.reading, delivery };
          const digest = writeJson(readingFile, reading);
          readings.push({
            consumer: spec.id,
            reading: { kind: "path-sha256", path: path.relative(repoRoot, readingFile), sha256: digest },
          });
          allAttempts.push(...run.production_write_attempts);
          if (run.stop.triggered) stop = run.stop;
        }
        trapSummary = { loaded: true, attempts: allAttempts.length, attempts_detail: allAttempts.slice(0, 20) };
        if (allAttempts.length > 0) reasons.push(`PRODUCTION-WRITE-REFUSED: ${allAttempts.length} attempt(s)`);
      }
      return finalize();
    }
    return finalize();
  } finally {
    // 无论成功/中止，收据都必须落（硬规则 7：动作与它的记录不许分离）。
  }

  function finalize() {
    const receipt = destroyCounterfactualSandbox({
      repoRoot,
      sandbox,
      stop,
      trap: trapSummary,
      isolation: isolation && isolation.state === "measured"
        ? {
            driver_active: isolation.driver_active,
            sandbox_driver_processes: isolation.sandbox_driver_processes.length,
            sandbox_workspace_config_present: isolation.sandbox_workspace_config_present,
            production_driver_processes: isolation.production_driver_processes,
          }
        : isolation,
    });
    const receiptFile = path.join(rawDir, entry.pair_id, `${role}-cleanup-receipt.json`);
    const receiptDigest = writeJson(receiptFile, receipt);
    if (!receipt.removed) reasons.push(`SANDBOX-NOT-REMOVED: ${receipt.sandbox_path}`);
    const member = {
      role,
      status: reasons.length === 0 ? "executed" : "not-evaluable",
      plan_action_id: arm.id,
      start_digest: shared.state_digest,
      measured_tree_oid: sandbox.measured_tree_oid,
      delivery_from_commit: deliverFromCommit,
      consumer_readings: readings,
      cleanup_receipt: { kind: "path-sha256", path: path.relative(repoRoot, receiptFile), sha256: receiptDigest },
      stop,
      trap: trapSummary,
      isolation: isolation && isolation.state === "measured"
        ? {
            measured: true,
            driver_active: isolation.driver_active,
            sandbox_driver_processes: isolation.sandbox_driver_processes.length,
            sandbox_workspace_config_present: isolation.sandbox_workspace_config_present,
            production_driver_processes: isolation.production_driver_processes,
          }
        : { measured: false, reason: isolation ? isolation.reason : "isolation not measured" },
    };
    if (reasons.length !== 0) member.not_evaluable_reason = reasons.join("; ");
    return { state: reasons.length === 0 ? "ok" : "aborted", member, reasons, shared };
  }
}

/** 由两个臂的产物组装一条配对记录（形状对齐 protocol.claims.counterfactual）。 */
export function buildPairRecord({ entry, prereg, arms, startedAt, finishedAt }) {
  const shared = arms[0]?.shared || null;
  const members = arms.map((a) => a.member).filter(isObj);
  const executed = members.length === 2 && members.every((m) => m.status === "executed");
  const record = {
    pair_id: entry.pair_id,
    origin_event_id: entry.origin_event_id,
    origin_event_commit: entry.origin_event_commit,
    origin_event_sha256: entry.origin_event_sha256,
    missing_item_index: entry.missing_item_index ?? null,
    missing_item: entry.missing_item,
    preregistered_at: entry.preregistered_at,
    started_at: startedAt,
    finished_at: finishedAt,
    shared_start: {
      commit: shared ? shared.commit : entry.origin_event_commit,
      tree_oid: shared ? shared.tree_oid : entry.origin_event_tree,
      state_digest: shared ? shared.state_digest : null,
      basis: "state_digest = sha256('pp-cf-start-v1\\n<commit>\\n<tree>\\n')；两组各自建成沙箱后再量一次 HEAD^{tree} 与声明比对（measured_tree_oid）",
    },
    isolation: {
      sandbox: "discardable-worktree",
      measured: executed,
      sandbox_instances: members.length,
      driver_active: executed ? members.some((m) => m.isolation?.driver_active === true) : false,
      driver_basis:
        "driver_active = 挂在【这个沙箱】上的驱动进程数 > 0（/proc 扫描，按 --root/cwd 归因）；同时量沙箱内有无 .quay/config.yml（无 ⇒ 结构上不是可被驱动的 workspace）。⛔ 整机上的 driver 数只作旁证记 production_driver_processes。",
      sandbox_workspace_config_present: executed ? members.some((m) => m.isolation?.sandbox_workspace_config_present === true) : null,
      production_writes: executed ? members.flatMap((m) => m.trap?.attempts_detail || []) : [],
      production_write_basis:
        "写探针（counterfactual-write-trap.cjs）以 --require 注入每个消费者；对受保护根的任何一次写被拒绝并逐条留痕。探针未加载 ⇒ 记 not-evaluable，⛔ 不记成零写入。",
      production_driver_processes: executed ? members.map((m) => m.isolation?.production_driver_processes ?? null) : [],
      production_writes_scope_limit:
        "覆盖 node fs 写面（sync/callback/promise/createWriteStream/open 写意图）。原生插件、消费者自己另起的子进程、直接 syscall 不在覆盖内——这就是「只用冻结 argv 的 node 消费者」是机制而非偏好的原因。",
    },
    members,
    downstream_ground_truth: false,
    downstream_ground_truth_basis:
      "两臂都在历史副本里运行：改变计划后产生的下游读数不是原事件结果，也不写回 corpus。原事件的 outcome_* 只存在于 corpus 记录里，本实验对 corpus 载体零写入。",
    preregistration_digest: preregistrationDigest(prereg, entry.pair_id),
    preregistration_binding: { kind: "path-sha256", path: PREREGISTRATION_REL, sha256: prereg.sha256 },
    generator_id: GENERATOR_ID,
    runner_version: RUNNER_VERSION,
    sources: [
      { kind: "path-sha256", path: PREREGISTRATION_REL, sha256: prereg.sha256 },
    ],
  };
  if (!executed) record.not_ground_truth_note = "未执行 ⇒ 本记录只保留预注册的动作面与不可执行理由，⛔ 不含任何下游读数。";
  return record;
}

/** 不可执行配对的记录：两个成员都如实 not-evaluable，理由来自预注册并附 corpus 事实。 */
export function buildNotEvaluableRecord({ entry, prereg, corpusRecord, startedAt, finishedAt }) {
  const shared = startStateDigest(REPO_ROOT, entry.origin_event_commit);
  const corpusFacts = corpusRecord
    ? `[corpus: block_kind=${corpusRecord.block_kind} outcome_class=${corpusRecord.outcome_class} authorization.level=${corpusRecord.authorization?.level}]`
    : "[corpus: record not found]";
  const reason = `${entry.not_evaluable.reason} ${corpusFacts}`;
  const mk = (role) => ({
    role,
    status: "not-evaluable",
    plan_action_id: entry[role]?.id || null,
    start_digest: shared.state === "ok" ? shared.state_digest : null,
    not_evaluable_reason: reason,
    consumer_readings: [],
    cleanup_receipt: null,
    isolation: { measured: false, reason: "未执行：动作面无可执行步骤，因此没有沙箱可测" },
  });
  return {
    pair_id: entry.pair_id,
    origin_event_id: entry.origin_event_id,
    origin_event_commit: entry.origin_event_commit,
    origin_event_sha256: entry.origin_event_sha256,
    missing_item_index: entry.missing_item_index ?? null,
    missing_item: entry.missing_item,
    preregistered_at: entry.preregistered_at,
    started_at: startedAt,
    finished_at: finishedAt,
    shared_start: {
      commit: shared.state === "ok" ? shared.commit : entry.origin_event_commit,
      tree_oid: shared.state === "ok" ? shared.tree_oid : entry.origin_event_tree,
      state_digest: shared.state === "ok" ? shared.state_digest : null,
      basis: "同 executed 配对：tree oid 定义起始状态（本配对未建沙箱，故无第二次测量）",
    },
    isolation: {
      sandbox: "discardable-worktree",
      measured: false,
      measured_note: "未执行 ⇒ 隔离未被测量。⛔ 不把「没测」写成「测过且干净」。",
      driver_active: false,
      driver_basis: "未运行消费者，因此不存在可被驱动的运行窗口",
      production_writes: [],
      production_write_basis: "未运行消费者（无写探针会话）",
    },
    members: [mk("action"), mk("control")],
    downstream_ground_truth: false,
    downstream_ground_truth_basis: "未执行 ⇒ 没有产生任何下游读数，更不存在把它当原事件结果的可能",
    preregistration_digest: preregistrationDigest(prereg, entry.pair_id),
    preregistration_binding: { kind: "path-sha256", path: PREREGISTRATION_REL, sha256: prereg.sha256 },
    generator_id: GENERATOR_ID,
    runner_version: RUNNER_VERSION,
    sources: [{ kind: "path-sha256", path: PREREGISTRATION_REL, sha256: prereg.sha256 }],
  };
}

// ── ⑦ 预检 / 计划 / 执行 ──────────────────────────────────────────────────────────────────────

export function loadCorpusIndex({ carrierRoot = CARRIER_ROOT } = {}) {
  const corpus = readCorpus(path.join(carrierRoot, "corpus.jsonl"));
  if (corpus.state !== "ok") return { state: corpus.state, reason: corpus.reason };
  const byId = new Map(corpus.records.map((r) => [r.event_id, r]));
  return { state: "ok", records: corpus.records, byId };
}

/**
 * 预检：只读。检查预注册与语料的对应面，⛔ 不建沙箱、不写盘。
 * 任何一项读不出来都进 reasons（具名），⛔ 不以默认值放行。
 */
export function preflight({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, prereg = null } = {}) {
  const p = prereg || loadPreregistration(path.join(carrierRoot, "counterfactual-preregistration.json"));
  const reasons = [];
  const missing = [];
  if (p.state !== "ok") {
    (p.state === "missing" ? missing : reasons).push(`PREREGISTRATION-${p.state.toUpperCase()}: ${p.reason}`);
    return { reasons, missing, executable: [], not_evaluable: [], sealed_queried: null };
  }
  const corpus = loadCorpusIndex({ carrierRoot });
  if (corpus.state !== "ok") {
    missing.push(`CORPUS-${corpus.state.toUpperCase()}: ${corpus.reason}`);
    return { reasons, missing, executable: [], not_evaluable: [], sealed_queried: null };
  }
  const executable = [];
  const notEvaluable = [];
  let sealedQueried = 0;
  for (const entry of p.doc.pairs) {
    const rec = corpus.byId.get(entry.origin_event_id);
    if (!rec) {
      reasons.push(`ORIGIN-EVENT-NOT-IN-CORPUS: ${entry.pair_id} -> ${entry.origin_event_id}`);
      continue;
    }
    if (rec.split !== "dev") {
      sealedQueried += 1;
      reasons.push(`SEALED-EVENT-REFUSED: ${entry.pair_id} -> ${rec.event_id} (split=${rec.split})`);
      continue;
    }
    const committed = rec.provenance?.event_commit;
    if (committed !== entry.origin_event_commit) {
      reasons.push(`START-COMMIT-DISAGREES-WITH-CORPUS: ${entry.pair_id}: prereg=${entry.origin_event_commit} corpus=${committed}`);
    }
    const shared = startStateDigest(repoRoot, entry.origin_event_commit);
    if (shared.state !== "ok") {
      missing.push(`START-STATE-NOT-EVALUABLE: ${entry.pair_id}: ${shared.reason}`);
      continue;
    }
    if (entry.origin_event_tree && shared.tree_oid !== entry.origin_event_tree) {
      reasons.push(`START-TREE-DISAGREES: ${entry.pair_id}: prereg=${entry.origin_event_tree} git=${shared.tree_oid}`);
    }
    (entry.executable ? executable : notEvaluable).push(entry.pair_id);
  }
  const stop = p.doc.stop_rules || {};
  if (typeof stop.max_wall_ms !== "number" || typeof stop.max_stdout_bytes !== "number") {
    reasons.push("STOP-RULES-MISSING: stop_rules.max_wall_ms / max_stdout_bytes 必须预注册为数值");
  }
  return { reasons, missing, executable, not_evaluable: notEvaluable, sealed_queried: sealedQueried, prereg: p, corpus };
}

/**
 * 执行（可执行子集）+ 组装全部记录并落盘。
 * ⛔ 只有 `--run` 会走到这里，且只有它写盘。
 */
export function runExperiment({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, sandboxRoot, only = null, procRoot = "/proc", progress = () => {} } = {}) {
  const pre = preflight({ repoRoot, carrierRoot });
  if (pre.reasons.length || pre.missing.length) {
    return { state: "refused", reasons: pre.reasons, missing: pre.missing };
  }
  const prereg = pre.prereg;
  const corpus = pre.corpus;
  const rawDir = path.join(carrierRoot, "counterfactual-raw");
  const records = [];
  const prodRoot = mainCheckoutRoot(repoRoot);
  const guardedRoots = [prodRoot, repoRoot].filter(isNonEmptyString);
  const deliverFromCommit = String(git(repoRoot, ["rev-parse", "HEAD"])).trim();
  const stopRules = prereg.doc.stop_rules;

  for (const entry of prereg.doc.pairs) {
    if (only && entry.pair_id !== only) continue;
    const corpusRecord = corpus.byId.get(entry.origin_event_id);
    if (!isObj(corpusRecord)) {
      return { state: "refused", reasons: [`ORIGIN-EVENT-NOT-IN-CORPUS: ${entry.pair_id}`], missing: [] };
    }
    // 原事件记录的摘要：执行端在**跑之前**算一次并写进记录，于是「跑完之后 corpus 被改过」当场可检。
    const boundEntry = { ...entry, origin_event_sha256: sha256(Buffer.from(stableStringify(corpusRecord), "utf8")) };
    const startedAt = iso(Date.now());
    if (!entry.executable) {
      const ne = buildNotEvaluableRecord({ entry: boundEntry, prereg, corpusRecord, startedAt, finishedAt: iso(Date.now()) });
      ne.sealed_queried = pre.sealed_queried;
      records.push(ne);
      progress(`not-evaluable ${entry.pair_id}`);
      continue;
    }
    const arms = [];
    for (const role of ["action", "control"]) {
      progress(`executing ${entry.pair_id}/${role}`);
      const arm = executeArm({
        entry: boundEntry,
        role,
        repoRoot,
        prereg,
        deliverFromCommit,
        sandboxRoot,
        rawDir,
        procRoot,
        guardedRoots,
        maxWallMs: stopRules.max_wall_ms,
        maxStdoutBytes: stopRules.max_stdout_bytes,
      });
      arms.push(arm);
    }
    const record = buildPairRecord({
      entry: boundEntry,
      prereg,
      arms,
      startedAt,
      finishedAt: iso(Date.now()),
    });
    record.sealed_queried = pre.sealed_queried;
    records.push(record);
    progress(`${record.members.every((m) => m.status === "executed") ? "executed" : "aborted"} ${entry.pair_id}`);
  }
  fs.mkdirSync(carrierRoot, { recursive: true });
  const recordsFile = path.join(carrierRoot, "counterfactual-records.jsonl");
  fs.writeFileSync(recordsFile, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");
  return { state: "ok", records, recordsFile, rawDir, deliver_from_commit: deliverFromCommit };
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────

function printPlan(out) {
  const lines = [];
  lines.push(`progress-path-repair — R6 counterfactual preflight`);
  lines.push(`executable pairs:   ${out.executable.length ? out.executable.join(", ") : "<none>"}`);
  lines.push(`not-evaluable pairs:${out.not_evaluable.length ? ` ${out.not_evaluable.join(", ")}` : " <none>"}`);
  lines.push(`sealed events queried: ${out.sealed_queried}`);
  for (const r of out.reasons) lines.push(`  reasons: ${r}`);
  for (const m of out.missing) lines.push(`  missing: ${m}`);
  return `${lines.join("\n")}\n`;
}

const USAGE = `usage: node experiments/progress-path-repair/run-counterfactual.mjs <--preflight|--plan|--run> [--json]
         [--only <pair_id>] [--repo-root <dir>] [--carrier-root <dir>] [--sandbox-root <dir>]
  --preflight  只读预检（不建沙箱、不写盘）
  --plan       打印将要执行/将被记为 not-evaluable 的清单（不写盘）
  --run        真正执行可执行子集，写 counterfactual-raw/ 与 counterfactual-records.jsonl
`;

export async function main(argv = process.argv.slice(2)) {
  const opts = { mode: null, json: false, only: null, repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT, sandboxRoot: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--preflight" || a === "--plan" || a === "--run") opts.mode = a.slice(2);
    else if (a === "--json") opts.json = true;
    else if (a === "--only") opts.only = argv[++i];
    else if (a === "--repo-root") opts.repoRoot = path.resolve(argv[++i]);
    else if (a === "--carrier-root") opts.carrierRoot = path.resolve(argv[++i]);
    else if (a === "--sandbox-root") opts.sandboxRoot = path.resolve(argv[++i]);
    else if (a === "--help" || a === "-h") {
      process.stdout.write(USAGE);
      return 0;
    } else {
      process.stderr.write(`unknown argument: ${a}\n${USAGE}`);
      return 2;
    }
  }
  if (!opts.mode) {
    process.stderr.write(`one of --preflight / --plan / --run is required\n${USAGE}`);
    return 2;
  }
  if (opts.mode === "run") {
    const out = runExperiment({
      repoRoot: opts.repoRoot,
      carrierRoot: opts.carrierRoot,
      sandboxRoot: opts.sandboxRoot,
      only: opts.only,
      progress: (m) => process.stderr.write(`${m}\n`),
    });
    if (opts.json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    else if (out.state === "ok") {
      process.stdout.write(`wrote ${out.records.length} record(s) to ${out.recordsFile}\n`);
      for (const r of out.records) {
        const detail = r.members.map((m) => `${m.role}=${m.status}`).join(" ");
        process.stdout.write(`  ${r.pair_id}: ${detail}\n`);
      }
    }
    return out.state === "ok" ? 0 : 1;
  }
  const pre = preflight({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot });
  if (opts.json) process.stdout.write(`${JSON.stringify({ mode: opts.mode, ...pre, prereg: undefined, corpus: undefined }, null, 2)}\n`);
  else process.stdout.write(printPlan(pre));
  return pre.reasons.length ? 1 : pre.missing.length ? 3 : 0;
}

const invokedDirectly = (() => {
  try {
    return process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  main().then((code) => process.exit(code));
}
