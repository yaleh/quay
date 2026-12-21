// kernel/task-read-authority.ts — WHERE a task's status is read from.
//
// 人 2026-12-15 裁定（C = (a)）：task store 的权威载体是 **merge-target ref**，不是主检出工作树。
// 现场：主检出停在 `author`（`develop..author`=6、`author..develop`=18），盘上 `tasks/THSR-005.md`
// 是 `ready`、`git show develop:tasks/THSR-005.md` 是 `done`，而 MCP `task_get` 读盘 ⇒ 读面报
// ready；goal 缺口计算读的也是同一份盘上文件。两个读面各自都自称权威，且都不带「这是哪个 ref 的
// 读数」（硬规则 3b：缺一个「读不到 / 读的是哪里」的取值）。
//
// 本文件是那次改造的**唯一读取器**：store 的读面（task_get / task_list）与 goal 缺口计算
// （`goal-driver.ts` 的 `readTaskFacts` → `computeGoalGaps`）都经它读 merge-target ref。它住在
// kernel 而不是任一消费方，理由与 `kernel/frontmatter.ts` 一致：store 是产品判据
// （`packages/**` ⛔ 不得反向 import `plugin/**`），goal-driver 在机制层，两层唯一的共同合法落点
// 是 kernel（只 import `node:*`）。
//
// ⛔ 这里只做【读】：写面（status 翻转落主检出 author，再由 propagate / ff-only 同步到 develop）
// 一个字节都不动。
//
// ── 四态，⛔ 不互相折叠（每一态都是独立取值，硬规则 3/3b）────────────────────────────────
//   present        ref 上该任务文件存在 → 返回**原始文件内容**（投影由各层用自己的单源投影做：
//                  store 走 `parse()` + `toViewModel()`，插件层走 `frontmatterStatus`）。
//   absent         ref 可读、但该 id 不在 ref 上（新立案、尚未传播）→ `absent-on-merge-target`。
//                  ⛔ 不猜 ready/todo，⛔ 不静默回退盘上值。
//   not-evaluated  ref 不可解析 / 不是 git 仓库 / 读失败 → 带 reason。⛔ 永不折成盘上值。
//   （第四个「本工作区没有 merge-target 概念」由 `resolveReadAuthority().active === false` 承载：
//     那时读面保持今日行为，逐字不变。这不是静默回退——它是「没有声明权威载体」这一独立取值。）
//
// ── 激活（active）判据，⛔ 不猜 ────────────────────────────────────────────────────────────
// 只有当**工作区自己声明了 merge target**时读面才切到 ref：从 tasksDir 向上找到第一个
// `.quay/config.yml`，读它的 `loop.merge_target`（缺省回 `loop.fork_baseline`）。没有声明 ⇒
// inactive（读盘，与今日逐字相同）。**为什么不默认 "develop"**：本仓的 `init` 明确不写
// `merge_target`（`quay-init.test.mjs` 断言它必须缺席），一个不声明它的工作区没有任何事实说
// 「develop 是本仓的合并目标」；凭 `?? "develop"` 去猜，正是本任务要消灭的那类猜测（硬规则 4
// 推论：一个结构上不可取的量不能当判据）。声明了但 ref 解析不了 ⇒ active + not-evaluated。
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
// 「realpath 成功则取之，否则 path.resolve」只有一份实现（plugin/test/fs-path.test.mjs 的位置判据
// 恰好只允许每个交付面一处）。⛔ 本文件不重写它的函数体（硬规则 5b）。
import { realpathOrResolve } from "./fs-path.ts";
// The blob-OID persistent cache — ONE implementation, shared with `plugin/scripts/ready-pool-check.ts`
// (tasks/gap-task-read-authority-ref-batch-reread-per-page AC4). The ref read below is the store's
// read face: without the cache it re-read every task blob on every query (3,639 ms for 3,698 tasks
// to return 3,371 bytes), because a ref read is content-addressed and the same blob OID always has
// byte-identical content.
import { loadBlobParseCache, listRefTaskBlobs, parseCatFileBatch, noteBlobCacheInProcessHit } from "./git-blob-parse-cache.ts";

/** 声明 merge target 的配置键（同一个 `loop:` 段里，前者优先）。 */
export const MERGE_TARGET_CONFIG_KEYS = ["merge_target", "fork_baseline"] as const;

/** 读数三态（见文件头）。 */
export type TaskRefReadingKind = "present" | "absent" | "not-evaluated";

export interface TaskRefReading {
  kind: TaskRefReadingKind;
  /** present 时是 ref 上该任务文件的原始字节（UTF-8）；其余两态为 null。 */
  text: string | null;
  /** 权威 ref 名（声明得来；inactive 时 null）。 */
  ref: string | null;
  /** 该 ref 本轮解析到的 commit（不可解析时 null）。 */
  refSha: string | null;
  /** not-evaluated 的成因；其余态为 null。 */
  reason: string | null;
}

export interface ReadAuthority {
  /** false ⇒ 本工作区没有声明权威载体，读面保持今日行为（读盘，逐字不变）。 */
  active: boolean;
  /** active === false 时的成因（诊断用）。 */
  inactiveReason: string | null;
  /** git 工作树根；declared-but-not-a-git-repository 时 null。 */
  gitRoot: string | null;
  /** 声明的 merge-target ref 名。 */
  ref: string | null;
  /** tasksDir 相对 gitRoot 的 POSIX 路径（如 "tasks"）；gitRoot 不可解析时 null。 */
  relTasksDir: string | null;
  /** 声明来源文件（`.quay/config.yml` 的绝对路径）。 */
  declarationFile: string | null;
}

const INACTIVE_NO_DECLARATION = "no-merge-target-declared";

/** 从 `dir` 向上找第一个 `.quay/config.yml`（含 `dir` 自身），返回路径或 null。 */
function findWorkspaceConfig(dir: string): string | null {
  let cur = path.resolve(dir);
  for (;;) {
    const candidate = path.join(cur, ".quay", "config.yml");
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // not here — keep walking
    }
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

/** 一个 YAML 标量：去掉行尾注释与成对引号。 */
function cleanScalar(raw: string): string {
  let v = raw;
  // A `#` comment only starts after whitespace (or at line start) — `develop#x` is a literal.
  const hash = v.search(/(^|\s)#/);
  if (hash >= 0) v = v.slice(0, hash);
  v = v.trim();
  if (
    (v.startsWith('"') && v.endsWith('"') && v.length >= 2) ||
    (v.startsWith("'") && v.endsWith("'") && v.length >= 2)
  ) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

/**
 * 从工作区配置里读出声明的 merge target（先 `merge_target`，再 `fork_baseline`）。
 *
 * ⛔ 不用 YAML 库：kernel 只 import `node:*`（这是它被两层同时 import 的前提）。这里只取
 * `loop:` 段下的两个**简单标量**键，按行扫描即可——值的边界是行尾，不需要 YAML 语义。键必须
 * 在 `loop:` 段内（段外的同名键不是本判据的输入），段的边界是下一个顶层键（列 0 的 `\w`）。
 */
export function readDeclaredMergeTarget(configText: string): string | null {
  const lines = configText.split(/\r?\n/);
  let inLoop = false;
  const found = new Map<string, string>();
  for (const line of lines) {
    if (/^[A-Za-z0-9_"'.-]+\s*:/.test(line)) {
      // A top-level key: `loop:` opens the section, any other closes it.
      inLoop = /^loop\s*:/.test(line);
      continue;
    }
    if (!inLoop) continue;
    const m = line.match(/^\s+([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    if (!(MERGE_TARGET_CONFIG_KEYS as readonly string[]).includes(key)) continue;
    if (found.has(key)) continue;
    const value = cleanScalar(m[2]);
    if (value !== "") found.set(key, value);
  }
  for (const key of MERGE_TARGET_CONFIG_KEYS) {
    const v = found.get(key);
    if (v) return v;
  }
  return null;
}

function gitOut(cwd: string, args: string[], opts: { input?: string; maxBuffer?: number } = {}): {
  ok: boolean;
  out: string;
} {
  try {
    const out = execFileSync("git", ["-C", cwd, ...args], {
      timeout: 30_000,
      maxBuffer: opts.maxBuffer ?? 64 * 1024 * 1024,
      input: opts.input,
      stdio: ["pipe", "pipe", "ignore"],
    }).toString("utf8");
    return { ok: true, out };
  } catch {
    return { ok: false, out: "" };
  }
}

/**
 * 解析本 store 的读面权威。纯读取 + 至多一次 `git rev-parse`（仅在工作区**声明了** merge target
 * 时才 spawn——没声明的工作区零成本，这也是本仓所有 temp-dir 单测保持逐字不变的原因）。
 */
export function resolveReadAuthority(tasksDir: string): ReadAuthority {
  const tasksAbs = path.resolve(tasksDir);
  const configFile = findWorkspaceConfig(tasksAbs);
  if (configFile === null) {
    return {
      active: false,
      inactiveReason: INACTIVE_NO_DECLARATION,
      gitRoot: null,
      ref: null,
      relTasksDir: null,
      declarationFile: null,
    };
  }
  let configText = "";
  try {
    configText = fs.readFileSync(configFile, "utf8");
  } catch {
    configText = "";
  }
  const declaredRef = readDeclaredMergeTarget(configText);
  if (declaredRef === null) {
    return {
      active: false,
      inactiveReason: INACTIVE_NO_DECLARATION,
      gitRoot: null,
      ref: null,
      relTasksDir: null,
      declarationFile: configFile,
    };
  }
  // Declared ⇒ the authority IS this ref, whether or not it resolves. An unresolvable ref is
  // `not-evaluated` at read time — never a fall-back to the working tree.
  const top = gitOut(tasksAbs, ["rev-parse", "--show-toplevel"]);
  if (!top.ok || top.out.trim() === "") {
    return {
      active: true,
      inactiveReason: null,
      gitRoot: null,
      ref: declaredRef,
      relTasksDir: null,
      declarationFile: configFile,
    };
  }
  const gitRoot = realpathOrResolve(top.out.trim());
  const tasksReal = realpathOrResolve(tasksAbs);
  const rel = path.relative(gitRoot, tasksReal);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    // The ref structurally cannot carry this store (it is not inside the repository).
    return {
      active: false,
      inactiveReason: "tasks-dir-outside-git-root",
      gitRoot,
      ref: declaredRef,
      relTasksDir: null,
      declarationFile: configFile,
    };
  }
  return {
    active: true,
    inactiveReason: null,
    gitRoot,
    ref: declaredRef,
    relTasksDir: rel.split(path.sep).join("/"),
    declarationFile: configFile,
  };
}

function refPathFor(authority: ReadAuthority, taskId: string): string | null {
  if (authority.relTasksDir === null) return null;
  return authority.relTasksDir === "" ? `${taskId}.md` : `${authority.relTasksDir}/${taskId}.md`;
}

function resolveRefSha(authority: ReadAuthority): { sha: string | null; reason: string | null } {
  if (authority.gitRoot === null) {
    return { sha: null, reason: "not-a-git-worktree" };
  }
  const rp = gitOut(authority.gitRoot, ["rev-parse", "--verify", "--quiet", `${authority.ref}^{commit}`]);
  const sha = rp.ok ? rp.out.trim() : "";
  if (!rp.ok || sha === "") {
    return { sha: null, reason: `ref-unresolvable:${authority.ref}` };
  }
  return { sha, reason: null };
}

/** 单个任务文件在 merge-target ref 上的读数（见文件头的四态）。 */
export function readTaskFileAtRef(authority: ReadAuthority, taskId: string): TaskRefReading {
  const { sha, reason } = resolveRefSha(authority);
  if (sha === null) {
    return { kind: "not-evaluated", text: null, ref: authority.ref, refSha: null, reason };
  }
  const relPath = refPathFor(authority, taskId);
  if (relPath === null || authority.gitRoot === null) {
    return {
      kind: "not-evaluated",
      text: null,
      ref: authority.ref,
      refSha: sha,
      reason: "tasks-dir-not-in-ref",
    };
  }
  try {
    const buf = execFileSync("git", ["-C", authority.gitRoot, "cat-file", "--batch"], {
      timeout: 30_000,
      maxBuffer: 64 * 1024 * 1024,
      input: `${sha}:${relPath}\n`,
      stdio: ["pipe", "pipe", "ignore"],
    });
    const parsed = parseCatFileBatch(buf, [`${sha}:${relPath}`]);
    const text = parsed.get(`${sha}:${relPath}`) ?? null;
    if (text === null) {
      return { kind: "absent", text: null, ref: authority.ref, refSha: sha, reason: null };
    }
    return { kind: "present", text, ref: authority.ref, refSha: sha, reason: null };
  } catch {
    // The ref resolved a moment ago but the read failed (race with a gc/prune, IO error):
    // unreadable ⇒ not-evaluated, never a silent disk fallback.
    return { kind: "not-evaluated", text: null, ref: authority.ref, refSha: sha, reason: "ref-read-failed" };
  }
}

// ── 整店读数的 blob-OID 缓存（tasks/gap-task-read-authority-ref-batch-reread-per-page）──────────
// 缓存文件落在 `<git-common-dir>/quay-ready-pool-cache/`（与 ready-pool-check 同一个目录、同一份
// 实现）——⛔ 不在 `.quay/`（那会弄脏工作树），⛔ 不在工作树（worktree 共享 common dir，对象寻址
// 的缓存本来就该跟着对象库走）。
// `QUAY_TASK_READ_CACHE=0` 是负控制：关掉后走修复前的原路径（每次整店 `cat-file`），结果逐字相同，
// 只有代价不同——这正是「缓存只可能花时间、不可能改答案」的可取假点。
const TASK_READ_CACHE_FILE = "task-read-cache.json";
const TASK_READ_CACHE_VERSION = 1;

// ── 进程内 memo：**按 ref 的 commit OID 键**，不是按时间/不是按 store ───────────────────────────
// 持久缓存文件把「整店读」的代价从 3,570 ms 的 `cat-file` 降到一次读文件 + 一次 JSON.parse；在
// 3,699 个任务的真实库上那仍是 ~200 ms（29.5 M 字符 / 39 MB）。长驻的 MCP server 每轮查询都重复
// 这一次 parse，纯属把同一份内容重新解一遍——而 ref 的 OID 就是内容身份：**同一个 OID ⇒ 逐字节相同
// 的 blob ⇒ 同一个 Map**。所以进程内 memo 的键是 `resolveRefSha()` 每轮重新解析出的 sha：
//   · ref 前进 ⇒ sha 变 ⇒ 未命中 ⇒ 重新读（**无 TTL、无 mtime 窗口**，新状态立即可见）；
//   · 同一个 OID ⇒ 命中（内容寻址使「命中」不可能给出别的内容的答案）。
// ⛔ 只做**读**：返回的 Map 由 `readingsForStore` 逐条投影成新的 TaskRefReading，⛔ 不原地改它。
// ⛔ WeakMap 按 authority 对象分桶：两个不同 workspace 的 authority 各自一份，sha 相同也不会串味。
let _filesMemo = new WeakMap<ReadAuthority, { sha: string; files: Map<string, string> }>();

/** Drop the in-process ref-read memo (tests: the persistent cache's failure arms are only reachable
 *  when the process re-reads the file — the memo is content-addressed, so it can never serve a
 *  WRONG answer, only hide a cache-file state that a fresh process would see). */
export function resetTaskReadFilesMemo(): void {
  // `WeakMap` has no `clear()`; a fresh instance drops every prior entry.
  _filesMemo = new WeakMap();
}

/** 读面缓存的 kill-switch（测试/实验缝，不是生产旋钮）。**每次调用读**，不在 import 时冻结。 */
export function taskReadCacheEnabled(): boolean {
  return process.env.QUAY_TASK_READ_CACHE !== "0";
}

/** 缓存文件的字节上限（每次调用读——模块级 const 会在 import 时冻结，测不动淘汰路径）。
 *  默认 64 MiB 与 ready-pool 的既有上限同值（不是新阈值）：本仓 3,698 个任务的原始文本共
 *  36.5 MB，缓存的编码体积同量级，正常轮询永不触顶，而无限增长仍被兜住。 */
export function taskReadCacheMaxBytes(): number {
  return Number(process.env.QUAY_TASK_READ_CACHE_MAX_BYTES) || 64 * 1024 * 1024;
}

/**
 * 整店的 ref 读数（list 面用）：`ls-tree` 命名内容（数十 ms），只有缓存未命中的 blob OID 才走一次
 * 批量 `cat-file`。返回的 Map 只含 ref 上**存在**的 `<taskId> → 原始内容`；盘上存在而 ref 缺失的 id
 * 由调用方按 `absent` 处理。
 *
 * ⛔ 四态不折叠（硬规则 3b）：`ls-tree` 读不成 ⇒ `not-evaluated`（⛔ 不是「ref 上什么都没有」）。
 * 缓存文件本身坏了 / 版本不符 / 不可读 ⇒ fail-soft 回退原路径，读数**逐字相同**，只有
 * `lastBlobCacheReading()` 里的诊断态不同（见 kernel/git-blob-parse-cache.ts 的 BlobCacheState）。
 */
export function readTaskFilesAtRef(
  authority: ReadAuthority,
): { kind: "ok"; files: Map<string, string>; refSha: string | null } | { kind: "not-evaluated"; reason: string; refSha: null } {
  const { sha, reason } = resolveRefSha(authority);
  if (sha === null) return { kind: "not-evaluated", reason, refSha: null };
  if (authority.gitRoot === null || authority.relTasksDir === null) {
    return { kind: "not-evaluated", reason: "tasks-dir-not-in-ref", refSha: null };
  }
  // 进程内 memo（见上）：同一个 commit OID ⇒ 同一份内容 ⇒ 同一个 Map。⛔ 在 `ls-tree` 之前命中——
  // sha 不变时树也不可能变，再列一次只是重复同一次内容身份查询。
  // ⛔ memo 与持久缓存共用一个 kill-switch（`QUAY_TASK_READ_CACHE=0`）：负控制要还原的是**整个
  // 缓存层**（每次整店重读），只关掉文件而留着 memo，会让「缓存回退」这条判据取不到假。
  const enabled = taskReadCacheEnabled();
  const memo = enabled ? _filesMemo.get(authority) : undefined;
  if (memo !== undefined && memo.sha === sha) {
    // Report the hit, so a memoized poll is distinguishable from a cold one (硬规则 3b).
    noteBlobCacheInProcessHit(memo.files.size);
    return { kind: "ok", files: memo.files, refSha: sha };
  }
  const blobs = listRefTaskBlobs(authority.gitRoot, authority.relTasksDir, sha);
  if (blobs === null) return { kind: "not-evaluated", reason: "ref-read-failed", refSha: null };
  const files = loadBlobParseCache<string>(
    {
      gitRoot: authority.gitRoot,
      relTasksDir: authority.relTasksDir,
      ref: sha,
      ids: "all",
      cacheFileName: TASK_READ_CACHE_FILE,
      version: TASK_READ_CACHE_VERSION,
      enabled,
      maxBytes: taskReadCacheMaxBytes(),
      // 这一层的缓存值是**原始文本**（投影由 store 的 parse()/toViewModel() 做，插件层用自己的
      // frontmatterStatus）。⛔ 不在这里 parse：两个消费方的投影不同，缓存原始字节才能同时服务。
      parse: (text) => text,
    },
    blobs,
  );
  if (enabled) _filesMemo.set(authority, { sha, files });
  return { kind: "ok", files, refSha: sha };
}
