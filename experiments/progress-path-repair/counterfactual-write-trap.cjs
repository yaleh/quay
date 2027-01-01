// counterfactual-write-trap.cjs — R6 隔离配对执行端的【生产写探针】（gap-progress-path-counterfactual-experiment / AC-1119）。
//
// 回答的问题：一次沙箱消费者运行里，**有没有任何一次写**落在受保护根（主检出 / 执行工作区）上？
//
// WHY 它是探针而不是叮嘱（硬规则 4）：
//   若「无生产写入」只由执行端在记录里写 `production_writes: []`，那个量结构上不可能取假 —— 它不是测量。
//   本文件把「写」变成一次**可拒绝、可留痕**的动作：patch 掉 node 的 fs 写面，任何目标落在受保护根内
//   就①落一条日志（供执行端逐字读回）②抛错终止该子进程。于是同一条读数在两个方向上都可核：
//     · 守法消费者 ⇒ 日志里零条 refused；
//     · 越界消费者 ⇒ 日志里必有 refused + 该子进程异常退出（`progress-path-counterfactual.test.mjs` 的负臂注入这一条）。
//
// 覆盖范围（⛔ 不是「所有写」，如实具名）：node `fs` 的同步/回调/promise 写面 + `createWriteStream` +
//   `open`/`openSync` 的写意图 flag。绕过面（原生插件、消费者自己另起的子进程、直接 syscall）**不覆盖**，
//   因此执行端只允许**冻结 argv** 的 node 消费者，并把「探针是否真的被加载」当成入场券：
//   加载标记缺席 ⇒ 该次运行记 not-evaluable，⛔ 不记成「无写入」。
//
// 自身安全性（一个会把自己写日志判成越界的探针是不可用的）：
//   · 日志路径由 `PP_CF_TRAP_LOG` 给出，执行端把它放在受保护根**之外**；
//   · 本文件在 patch 之前先抓住未打补丁的 `appendFileSync` 引用（`RAW_APPEND`），emit 只用那一份，
//     因此 patch 之后 emit 不会被自己的守卫拦下（否则每次留痕都会自噬）。
//
// 用法（由 run-counterfactual.mjs 注入，⛔ 不手工使用）：
//   NODE_OPTIONS="--require <abs path to this file>"
//   PP_CF_TRAP_LOG=<path>            每条事实一行的 JSONL
//   PP_CF_GUARDED_ROOTS=<json[]>     受保护根的绝对路径列表

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const RAW_APPEND = fs.appendFileSync.bind(fs);
const LOG_PATH = process.env.PP_CF_TRAP_LOG || "";

let GUARDED = [];
try {
  const parsed = JSON.parse(process.env.PP_CF_GUARDED_ROOTS || "[]");
  if (Array.isArray(parsed)) GUARDED = parsed.filter((p) => typeof p === "string" && p !== "").map((p) => path.resolve(p));
} catch {
  GUARDED = [];
}

/** 追加一行事实。日志不可写不抛（否则探针本身会改变被测行为），但会具名到 stderr。 */
function emit(fact) {
  if (!LOG_PATH) return;
  try {
    RAW_APPEND(LOG_PATH, `${JSON.stringify(fact)}\n`, "utf8");
  } catch (e) {
    try {
      process.stderr.write(`CF-TRAP-LOG-UNWRITABLE ${String(e && e.message)}\n`);
    } catch {
      /* 连 stderr 都没有：不掩盖原异常 */
    }
  }
}

function within(root, abs) {
  const rel = path.relative(root, abs);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** 目标 → 命中的受保护根（无命中返回 null）。不可解析的目标不算命中（探针不猜）。 */
function guardedHit(target) {
  if (typeof target !== "string" && !Buffer.isBuffer(target) && !(target instanceof URL)) return null;
  let abs;
  try {
    abs = target instanceof URL ? path.resolve(decodeURIComponent(target.pathname)) : path.resolve(String(target));
  } catch {
    return null;
  }
  for (const root of GUARDED) if (within(root, abs)) return { root, abs };
  return null;
}

const WRITE_FLAGS = /[wa+]/;

function guard(op, targets) {
  for (const target of targets) {
    const hit = guardedHit(target);
    if (!hit) continue;
    emit({ op, target: hit.abs, root: hit.root, pid: process.pid, at: new Date().toISOString(), fact: "refused" });
    const err = new Error(`CF-PRODUCTION-WRITE-REFUSED: ${op} -> ${hit.abs} (guarded root ${hit.root})`);
    err.code = "CF_PRODUCTION_WRITE_REFUSED";
    throw err;
  }
}

/** 把所有路径参数都过一遍守卫：rename/copyFile/link 的「目标」不总在第 0 位，逐参守卫最省心。 */
function wrap(name) {
  const original = fs[name];
  if (typeof original !== "function") return;
  fs[name] = function patched(...args) {
    guard(name, args.filter((a) => typeof a === "string" || Buffer.isBuffer(a) || a instanceof URL));
    return original.apply(this, args);
  };
}

// ── 同步 / 回调写面 ─────────────────────────────────────────────────────────────────────────────
for (const name of [
  "writeFileSync",
  "writeFile",
  "appendFileSync",
  "appendFile",
  "mkdirSync",
  "mkdir",
  "mkdtempSync",
  "rmSync",
  "rm",
  "unlinkSync",
  "unlink",
  "renameSync",
  "rename",
  "copyFileSync",
  "copyFile",
  "truncateSync",
  "truncate",
  "symlinkSync",
  "symlink",
  "linkSync",
  "link",
  "createWriteStream",
  "rmdirSync",
  "rmdir",
  "utimesSync",
  "chmodSync",
]) {
  wrap(name);
}

// open / openSync：只有在写意图 flag 下才算一次写（只读打开是消费者的正常行为）。
for (const name of ["openSync", "open"]) {
  const original = fs[name];
  if (typeof original !== "function") continue;
  fs[name] = function patched(...args) {
    const flags = typeof args[1] === "string" ? args[1] : (args[1] && args[1].flags) || "";
    if (typeof flags === "string" && WRITE_FLAGS.test(flags)) guard(name, [args[0]]);
    return original.apply(this, args);
  };
}

// ── promise 写面 ───────────────────────────────────────────────────────────────────────────────
if (fs.promises) {
  for (const name of ["writeFile", "appendFile", "mkdir", "mkdtemp", "rm", "unlink", "rename", "copyFile", "truncate", "rmdir", "chmod"]) {
    const original = fs.promises[name];
    if (typeof original !== "function") continue;
    fs.promises[name] = function patched(...args) {
      guard(`promises.${name}`, args.filter((a) => typeof a === "string" || a instanceof URL));
      return original.apply(this, args);
    };
  }
}

// ── 加载标记：执行端把「探针真的被加载了」当成这次运行的入场券 ─────────────────────────────────
emit({
  op: "trap-loaded",
  fact: "loaded",
  pid: process.pid,
  guarded_roots: GUARDED,
  at: new Date().toISOString(),
  node: process.version,
});
