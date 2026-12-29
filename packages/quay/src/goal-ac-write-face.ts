// quay Core: goal-ac-write-face — the ONE implementation of the `goal_ac` WRITE-FACE rules.
// It carries four of them, all read by `store.ts write()` on its creation branch:
//   · AC-190 (goals/AC-190-task-ac.md): a NEW `delivery-critical` task must declare a non-empty
//     top-level `goal_ac`, because the label asserts a LONG-TERM guarantee only the goal layer backs.
//   · AC-1001 (goals/AC-1001-…): a queued (todo/ready, unparked) task whose TITLE names an ACTIVE
//     goal AC must declare that AC — derived when unambiguous, refused when the title names ≥2 (the
//     AC→task ownership reading must never say "absent" while the work is queued).
//   · AC-1075 (goals/AC-1075-…): the SAME judgment over a WIDER scope — the in-scope AC set is
//     {active, achieved} ACs of an ACTIVE goal, the judged task statuses are {todo, ready,
//     needs-human}, and `**PARKED**` is NOT an exemption. AC-1001's scope structurally exempted the
//     "a human holds the carrier" shape, so an achieved AC whose only carrier is a needs-human task
//     still read as "nobody owns this AC". Both scopes are values of ONE judge (`AC1001_SCOPE` /
//     `AC1075_SCOPE`) so the two rules cannot drift; the store runs the wider one.
//     A LATER recurrence (tasks/gap-ac1075-in-scope-set-grows-after-filing) added the set's THIRD arm:
//     the criterion's in-scope set GROWS AFTER FILING (`draft → active` is a goal-store write that
//     never reaches the task write face), so a carrier filed while its AC was still `draft` passed the
//     creation-time judgment and only turned red later — via its criterion, not its writer. The write
//     face's reading therefore ALSO admits every `draft` AC by status alone (⛔ it does not consult
//     that draft's `goal:`/GOAL status). ⛔ The criterion itself is untouched: a write face is allowed
//     to be WIDER than the criterion it enforces (it writes a link; the criterion counts a
//     population); the dangerous direction is the reverse.
//   · AC-1099 (goals/AC-1099-…): the SAME judge over the SAME task statuses, but a WIDER READING of
//     the in-scope AC set — a `draft` AC that declares `supersedes` on an ACHIEVED AC is in scope too,
//     with NO requirement on that draft AC's own `goal:`. The timestamp shows why the creation-time
//     reading cannot cover it by itself: a carrier filed while the AC was still `draft` got `allow`,
//     and the AC only became `active` two hours later, so the record landed with no `goal_ac` at all.
//     Additive: AC-1075's population is a strict subset of this one, and its criterion is untouched.
// See each rule's own section below for its defect history.
//
// WHY THIS MODULE EXISTS (tasks/gap-ac190-write-face-rule-unreachable-under-no-verify, 2026-09-14 —
// the rule's SECOND recurrence): the first fix (gap-ac190-goal-ac-rule-not-enforced-at-filing,
// 2026-09-13) put the judgment on "the moment of the write" and chose the WRONG moment — clause ③ of
// `plugin/scripts/precommit-guard.ts`, which only runs from the git `pre-commit` hook. Production
// filings never reach a hook: `task_write` → `store.ts write()` → `commitStoreWrite()` →
// `git commit --no-verify` (store-commit.ts:13-15 declares `--no-verify` as the DESIGN). Measured:
// 370/400 of the last 400 `tasks/` commits are store-commit-shaped ⇒ `--no-verify` ⇒ the hook
// judgment is STRUCTURALLY UNREACHABLE on the writer's path (hard rule 3b's mirror, and hard rule 4
// corollary 3: the previous fix's own e2e walked the HAND path, not the WRITER path). So the rule is
// now implemented where the writer actually is — `store.ts write()` — and this module is its single
// source: the store, the per-round detector and the pre-commit hook all acquire the SAME functions
// from here (hard rule 1: use the mechanism, don't hand-roll; hard rule 5b: fixing one instance is
// not the same as there being one instance).
//
// THE ARROW (why the predicate lives in Core, not in plugin/scripts): `plugin/scripts/
// goal-driver.ts`, `meta-driver.ts` and `packages/quay-native/src/store.ts` all already import from
// `packages/quay/src/`; nothing under `packages/quay/` imports `plugin/scripts/` for a JUDGMENT. The
// same move was made for the criterion-attribution predicate (goal-store.ts +
// plugin/scripts/criterion-failure-attribution-check.ts's `export { … } from` block) — that file is
// the template this one follows, including keeping the plugin-side import surface unchanged.
//
// ⚠️ The plugin-side script entry paths do NOT move: `plugin/scripts/long-term-guarantee-goal-backed-
// check.ts` (the per-round detector, AC-190's criterion) re-exports every name below, so its own
// importers — including `plugin/test/long-term-guarantee-goal-backed-check.test.mjs` — are unchanged.

import fs from "node:fs";
import path from "node:path";
import { parseFrontmatterCompletely } from "./task-parsing.ts";

// ── 生效线（显式 cutoff） ───────────────────────────────────────────────────────────────────────────
// 只对【生效线之后新立案】的任务 fail-closed。实测（2026-09-09）：带 delivery-critical 标签的任务
// 125 条、其中 120 条无 goal_ac；最新一条 first-add 时刻 2026-09-08T22:30:33Z。生效线取
// 2026-09-09T00:00:00Z ⇒ 存量全部 grandfathered（单独排期，⛔ 不在本任务清）。
export const ACTIVATION_LINE_ISO = "2026-09-09T00:00:00Z";

export const DELIVERY_CRITICAL_LABEL = "delivery-critical";

// 负控制注入的合成条目：一条「生效线之后、带 delivery-critical、无 goal_ac」的任务。
export const INJECTED_UNBACKED_ID = "gap-injected-unbacked-fixture";

/** 生效线时刻（ms epoch）。ISO 不可解析 ⇒ 0（一切任务都算之后 ⇒ fail-closed，宁可红不宁绿）。 */
export function activationLineMs(): number {
  const ms = Date.parse(ACTIVATION_LINE_ISO);
  return Number.isFinite(ms) ? ms : 0;
}

// ── 位置判定（纯函数，可被单测直接 import 不触发主流程） ──────────────────────────────────────────

export interface DeliveryCriticalTaskLike {
  id?: unknown;
  labels?: unknown;
  goal_ac?: unknown;
  /** first-add commit 时刻（ms epoch）；缺值/NaN = git 读不到 ⇒ 按新立案 fail-closed（缺值=未查≠旧）。 */
  filedAtMs?: unknown;
}

/** 带 delivery-critical 标签判定：读 labels 数组（frontmatter 位置），非手维护名单。 */
export function isDeliveryCritical(task: DeliveryCriticalTaskLike): boolean {
  return Array.isArray(task.labels) && task.labels.map(String).includes(DELIVERY_CRITICAL_LABEL);
}

/** goal_ac 非空判定：string 且 trim 后非空。缺值/空串/非 string ⇒ false（fail-closed）。 */
export function hasGoalAc(task: DeliveryCriticalTaskLike): boolean {
  const s = task?.goal_ac;
  return typeof s === "string" && s.trim() !== "";
}

/** 是否「生效线之后新立案」：filedAtMs ≥ cutoffMs。filedAtMs 缺值 ⇒ true（缺值=未查，fail-closed）。 */
export function filedAfterCutoff(task: DeliveryCriticalTaskLike, cutoffMs: number = activationLineMs()): boolean {
  const t = task?.filedAtMs;
  if (typeof t === "number" && Number.isFinite(t)) return t >= cutoffMs;
  return true;
}

/**
 * 枚举每条带 delivery-critical 标签的任务，判定其 goal_ac 是否非空。返回清单 + 总数（枚举，
 * 不布尔——硬规则③）：
 *   violating    — 生效线之后、带标签、goal_ac 空 ⇒ 报红
 *   compliant    — 生效线之后、带标签、goal_ac 非空
 *   grandfathered — 生效线之前、带标签（不分 goal_ac 有无，均不判红）
 *   grandfatheredNoGoalAc / grandfatheredWithGoalAc — 生效线之前的存量再按 goal_ac 有无拆开
 *     （DoD 要记的「存量条数 125/120」= 总数 / 无 goal_ac 那半边，单独排期）。
 */
export function evaluateDeliveryCritical(
  tasks: readonly DeliveryCriticalTaskLike[],
  cutoffMs: number = activationLineMs(),
): {
  violating: string[];
  compliant: string[];
  grandfathered: string[];
  grandfatheredNoGoalAc: string[];
  grandfatheredWithGoalAc: string[];
  total: number;
} {
  const violating: string[] = [];
  const compliant: string[] = [];
  const grandfathered: string[] = [];
  const grandfatheredNoGoalAc: string[] = [];
  const grandfatheredWithGoalAc: string[] = [];
  let total = 0;
  for (const t of tasks) {
    if (!isDeliveryCritical(t)) continue;
    total += 1;
    if (!filedAfterCutoff(t, cutoffMs)) {
      grandfathered.push(String(t.id));
      if (hasGoalAc(t)) grandfatheredWithGoalAc.push(String(t.id));
      else grandfatheredNoGoalAc.push(String(t.id));
    } else if (hasGoalAc(t)) {
      compliant.push(String(t.id));
    } else {
      violating.push(String(t.id));
    }
  }
  return { violating, compliant, grandfathered, grandfatheredNoGoalAc, grandfatheredWithGoalAc, total };
}

// ── 写入那一刻的判定（钩子与 store 的创建路径共用【这一个】） ──────────────────────────────────────

/** A task candidate AT the write face: the content that is (or is about to be) that path's bytes. */
export interface StagedTaskCandidate {
  /** repo-relative path (`tasks/<id>.md`) — printed on rejection as the remediation location. */
  rel: string;
  /** the content under judgment: the staged (index) blob for the hook, the just-serialized bytes for
   *  the store — either way, what the record WILL be, not a working-tree copy. */
  content: string;
  /** first-add ms epoch; null when the path has NO add commit (⇒ this write is filing it now). */
  filedAtMs: number | null;
}

/** The frontmatter block of a task file — ⛔ identical to the regex the callers already used, so the
 *  judgment reads the same bytes it always did. */
const FRONTMATTER_BLOCK_RE = /^---\r?\n([\s\S]*?)\r?\n---/;

/**
 * The write-surface position judgment: return the offender descriptions (empty = allow). Pure — the
 * caller supplies the candidates, so every branch is directly testable and every input axis
 * (label / goal_ac / first-add time / non-task path) can be driven to BOTH values (硬规则 4).
 *
 * The judgment is the detector's own (`isDeliveryCritical` ∧ `filedAfterCutoff` ∧ ¬`hasGoalAc`), in
 * the detector's own order, with the detector's activation line — the write surface cannot drift
 * from the round-level report (硬规则 1: one judgment, two moments).
 */
export function judgeStagedDeliveryCritical(
  candidates: readonly StagedTaskCandidate[],
  cutoffMs: number = activationLineMs(),
): string[] {
  const offenders: string[] = [];
  for (const c of candidates) {
    const fmMatch = c.content.match(FRONTMATTER_BLOCK_RE);
    // No frontmatter ⇒ not a task file this judgment can speak about (a deleted staged path, or a
    // file whose shape is judged elsewhere: task-contract-check / the task-file-violation-ledger).
    // ⛔ Not reported as a violation: this detector's subject is `delivery-critical` WITHOUT
    // `goal_ac`, and an unreadable frontmatter cannot carry the label (硬规则 3b's mirror: it must
    // not be reported as PASS either — it is simply not in this judgment's population).
    if (!fmMatch) continue;
    const fm = parseFrontmatterCompletely(fmMatch[1]) as Record<string, unknown>;
    // ⛔ `path.basename(c.rel, ".md")` — the EXACT expression the hook used before the move, so the
    // offender string stays byte-identical (AC8's before/after reading).
    const id = path.basename(c.rel, ".md");
    const task = {
      id,
      // ⛔ RAW `fm.labels` / `fm.goal_ac`, not a pre-projected copy: `isDeliveryCritical` /
      // `hasGoalAc` ARE the projections (array-normalize / non-empty-string), so feeding them the raw
      // field is byte-for-byte the same verdict while keeping this module free of a second reader.
      labels: fm.labels,
      goal_ac: fm.goal_ac,
      // A path with no add commit IS being filed by the write under judgment ⇒ "filed now". The
      // floor is the activation line so a host clock BEHIND the cutoff cannot silently grandfather a
      // brand-new file (fail-closed — the direction the detector's own 缺值⇒true takes).
      filedAtMs: c.filedAtMs ?? Math.max(Date.now(), cutoffMs),
    };
    if (!isDeliveryCritical(task)) continue;
    if (!filedAfterCutoff(task, cutoffMs)) continue; // pre-cutoff stock: same judgment ⇒ grandfathered
    if (hasGoalAc(task)) continue;
    offenders.push(`${c.rel} (id=${id})`);
  }
  return offenders;
}

// ── 启用条件：没有 goal 层的工作区不得被挡（硬规则 12 的镜像——不设未测量的限制） ──────────────────
// `store.ts` 是 VENDORED 交付物：第三方工作区可以完全没有 goal 层，`goal_ac` 在那里无处可指
// ⇒ 规则的前提不成立，判定必须显式关掉。条件必须【可判定】且【对第三方为假】：
//   `goals/` 是 quay-init 无条件 mkdir 的空目录 ⇒ 「目录存在」不构成区分（恒真）。
//   「载体里有 ≥1 条 goal 层记录」才构成区分——空 goals/ 与无 goals/ 都判为「无 goal 层」。
// 记录的形态谓词（`GOAL-*` / `AC-*` + `.md`）逐字取自 goal-store 的 list() 枚举（那份枚举没有导出，
// 这里复核过一次；若它改形，本条要跟着改）。
export const GOAL_CARRIER_DIR_NAME = "goals";

/** True when `goalDir` holds at least one goal-layer record — the goal layer is actually in use.
 *  读不到 / 目录不存在 / 目录为空 ⇒ false（⇒ 判定关闭 ⇒ 放行，第三方不被挡）。 */
export function goalCarrierHasRecords(goalDir: string | null | undefined): boolean {
  if (!goalDir) return false;
  try {
    return fs
      .readdirSync(goalDir)
      .some((f) => f.endsWith(".md") && (f.startsWith("GOAL-") || f.startsWith("AC-")));
  } catch {
    return false;
  }
}

/**
 * The WRITER's entry point (`store.ts write()`, creation path only): combine the enable condition
 * with the ONE judgment above and produce an attributable refusal. `null` = allow.
 *
 * SCOPE = CREATION (`existingRaw === null`), and that IS the grandfather semantics at the write face:
 * flipping the status of an existing pre-cutoff delivery-critical task must never be blocked, so the
 * caller only asks this question when it is creating. The activation line itself therefore stays
 * inert here — a creation IS "filed now" by construction (the candidate passes `filedAtMs: null`,
 * and the composite floors it to `max(now, cutoff)`), which is also why no literal date needed to
 * travel into this function's contract.
 */
export function writeFaceRejectionOnCreate(args: {
  id: string;
  rel: string;
  content: string;
  /** the workspace's goal-layer carrier dir (a sibling of tasks/); null = not resolvable. */
  goalDir: string | null;
}): string | null {
  if (!goalCarrierHasRecords(args.goalDir)) return null;
  const offenders = judgeStagedDeliveryCritical([{ rel: args.rel, content: args.content, filedAtMs: null }]);
  if (offenders.length === 0) return null;
  return (
    `refusing to create task "${args.id}": it carries the \`${DELIVERY_CRITICAL_LABEL}\` label ` +
    `but declares no top-level \`goal_ac\` (${offenders[0]}). A delivery-critical task asserts a ` +
    `LONG-TERM guarantee that must be backed by a goal-layer AC (AC-190), so it cannot be filed ` +
    `without one. Fix: add a top-level \`goal_ac: AC-<n>\` pointing at the owning AC (via ` +
    `\`task_write\`'s goal_ac field or \`task edit --goal-ac\`), then file again — or drop the ` +
    `\`${DELIVERY_CRITICAL_LABEL}\` label if this task carries no long-term guarantee.`
  );
}

// ── AC-1001 write face: a QUEUED task whose TITLE names an ACTIVE goal AC must declare it ──────────
//
// (tasks/gap-goal-ac-title-link-unguarded-at-write-face — AC-1001's SECOND recurrence.) `collectGoalAcTasks`
// (plugin/scripts/meta-driver.ts) reads AC→task OWNERSHIP from the top-level `goal_ac` and from nothing
// else, so a queued (todo/ready, unparked) task whose TITLE names an ACTIVE AC while omitting `goal_ac`
// makes that reading say "absent — no producer exists" while the work is in fact queued, and the driver
// can call the AC ownerless. The FIRST fix (tasks/gap-meta-goalacfromevidencekey-2, status done) derived
// the field only on the meta-driver's autoDrive evidenceKey path, so any OTHER producer (`task_write`,
// the CLI, a driver filing directly) re-created the same empty link — done ≠ the defect is gone from
// the source. This judgment sits at the ONE point every producer passes: `store.ts write()`'s CREATION
// branch.
//
// The predicate is AC-1001's OWN criterion, read the way that criterion reads it (its title / id /
// status / PARKED readings are reproduced here verbatim). The criterion is a shell one-liner embedded
// in the goal record with no importable implementation, so this module is where the two readings can
// converge; if the criterion's shape changes (goals/AC-1001-…), this section must follow.

/** The goal-layer carriers the ACTIVE-set reading walks — the criterion's own `/^AC-.*[.]md/`. */
const AC_CARRIER_FILE_RE = /^AC-.*[.]md$/;

/** The criterion's `active` membership reading: `^id:[ \t]*(AC-[0-9]+)` ∧ `^status:[ \t]*([a-z-]+)`. */
const AC_ID_LINE_RE = /^id:[ \t]*(AC-[0-9]+)/m;
const AC_STATUS_LINE_RE = /^status:[ \t]*([a-z-]+)/m;

/** The criterion's title reading: every distinct `AC-<n>` token in the title. */
const AC_ID_TOKEN_RE = /AC-[0-9]+/g;

/** The statuses AC-1001 judges — "queued": still in the pool, no worker serving it. */
const QUEUED_STATUSES: ReadonlySet<string> = new Set(["todo", "ready"]);

/**
 * The ACTIVE goal-AC set of a workspace's goal layer, read exactly as `goal gate AC-1001` reads it.
 *
 * `evaluated:false` means the carrier DIRECTORY could not be read (missing / unreadable) — ⛔ NOT the
 * same value as "there are no active ACs" (硬规则 3b: a judge that cannot read its input must not
 * return a value shaped like PASS). A single carrier file that cannot be read or carries no `id`
 * line is enumerated in `unreadable` instead: the rest of the set is still a real reading, and the
 * unreadable file is reported rather than silently treated as "not active".
 */
export function activeAcIds(goalDir: string | null | undefined): {
  evaluated: boolean;
  ids: string[];
  unreadable: string[];
} {
  if (!goalDir) return { evaluated: false, ids: [], unreadable: [] };
  let entries: string[];
  try {
    entries = fs.readdirSync(goalDir);
  } catch {
    return { evaluated: false, ids: [], unreadable: [] };
  }
  const ids = new Set<string>();
  const unreadable: string[] = [];
  // Sorted so the reading (and the id list a refusal names) is deterministic across filesystems.
  for (const f of entries.filter((e) => AC_CARRIER_FILE_RE.test(e)).sort()) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(goalDir, f), "utf8");
    } catch {
      unreadable.push(f);
      continue;
    }
    const id = (text.match(AC_ID_LINE_RE) || [])[1];
    if (!id) {
      unreadable.push(f);
      continue;
    }
    const status = (text.match(AC_STATUS_LINE_RE) || [])[1];
    if (status === "active") ids.add(id);
  }
  return { evaluated: true, ids: [...ids], unreadable };
}

// ── AC-1075 write face: the SAME judgment over a WIDER scope ───────────────────────────────────────
//
// (tasks/gap-ac1075-goal-ac-write-face-scope-achieved-needs-human — AC-1075's criterion.) AC-1001's
// scope is structurally blind to the shape it was filed to remove, one layer out: its in-scope AC set
// is `status === "active"` only, its judged task statuses are {todo, ready}, and a `**PARKED**` body
// exempts the task. So an ACHIEVED AC whose only carrier is a `needs-human` (human-held, PARKED) task
// reads as "nobody owns this AC" — the very reading AC-1001 exists to prevent. Measured on the goal
// layer 2026-12-27: 3 carriers of exactly that shape (all filed BEFORE the rule landed), and the
// criterion that names them exits 1.
//
// ⛔ NOT a second judge: the predicate stays the one in `judgeGoalAcOnCreate`; what AC-1075 adds is a
// SCOPE VALUE (`AC1075_SCOPE`) plus a WIDER reading of the in-scope AC set (`acInScopeIds`). The two
// rules cannot drift because there is one judge and two scope constants.
//
// THE READING IS THE CRITERION'S OWN, reproduced here (goals/AC-1075-…):
//   in scope  = AC whose `status ∈ {active, achieved}` ∧ whose `goal:` names a `status: active` GOAL.
//   ⛔ A missing GOAL carrier / a non-active GOAL puts the AC OUT of scope — the criterion's `goals`
//   map simply has no entry for it, i.e. "not in the set", NOT "unreadable" (硬规则 3b's other
//   direction: don't manufacture a not-evaluated state the criterion itself doesn't have).
//   What IS not-evaluated: the carrier DIRECTORY being unreadable (`evaluated:false`), and a single
//   carrier file that cannot be read or yields no `id` (`unreadable` — reported, never silently
//   folded into "not in scope").

/** The goal-layer GOAL carriers the active-goal reading walks. */
const GOAL_CARRIER_FILE_RE = /^GOAL-.*[.]md$/;

/** The criterion's GOAL readings: `^id:[ \t]*(GOAL-[0-9]+)` ∧ `^status:[ \t]*([a-z-]+)`. */
const GOAL_ID_LINE_RE = /^id:[ \t]*(GOAL-[0-9]+)/m;
const GOAL_STATUS_LINE_RE = /^status:[ \t]*([a-z-]+)/m;

/** The AC's owning-GOAL reading: the criterion's `f(fm,"goal")` on an `AC-*` carrier. */
const AC_GOAL_LINE_RE = /^goal:[ \t]*(GOAL-[0-9]+)/m;

/** The AC statuses AC-1075 puts in scope — an `achieved` AC still needs an owner. */
const AC1075_AC_STATUSES: ReadonlySet<string> = new Set(["active", "achieved"]);

/**
 * AC-1075's DRAFT arm (tasks/gap-ac1075-in-scope-set-grows-after-filing): a `draft` AC is in the
 * WRITE FACE's population by its STATUS ALONE. ⛔ This arm deliberately consults NEITHER the draft's
 * own `goal:` NOR that GOAL's status — a draft AC is precisely the shape that will enter the
 * criterion's set LATER, and asking the GOAL store for a second, mutable input would give this axis
 * an input that changes underneath the reading (AC-1099's arm needs `supersedes` ⇒ `achieved`, and
 * measured 7 of the 8 `draft` ACs in this store do not carry that shape at all).
 *
 * The statuses that must NOT enter are the terminal ones — `superseded` / `retired` / `needs-human`
 * — because those are the goal layer's own way of saying "this AC no longer needs an owner".
 */
const AC1075_DRAFT_STATUS = "draft";

/** The task statuses AC-1075 judges — queued PLUS human-held (`needs-human`). */
const AC1075_TASK_STATUSES: ReadonlySet<string> = new Set(["todo", "ready", "needs-human"]);

/**
 * AC-1099's arm: the `status` a superseder must carry to enter through it, and the `status` its
 * `supersedes` target must carry. Both are the criterion's own literals
 * (goals/AC-1099-…: `if(a.status==='draft') … if(tg&&tg.status==='achieved')`).
 */
const AC1099_SUPERSEDER_STATUS = "draft";
const AC1099_TARGET_STATUS = "achieved";

/** The criterion's `fmOf`: the YAML frontmatter body, or `null` when the carrier has none. */
function frontmatterOf(text: string): string | null {
  if (!text.startsWith("---")) return null;
  const end = text.indexOf("\n---", 3);
  return end < 0 ? null : text.slice(3, end);
}

/** The criterion's `strip`: quote characters are YAML quoting, not part of an id. */
function unquote(value: string): string {
  return value.split('"').join("").split("'").join("").trim();
}

/**
 * The criterion's `lst(fm,"supersedes")`: BOTH YAML list shapes are real in this store —
 *   inline: `supersedes: [AC-1074]`   ·   block: `supersedes:` followed by `  - AC-1074` lines.
 * Read from the FRONTMATTER only (the criterion reads `fm`), so a body line that happens to start
 * with `supersedes:` is not a declaration. ⛔ Not a "missing ⇒ unreadable" state: an AC with no
 * `supersedes` key simply declares no supersession (the criterion's `[]`).
 */
function readSupersedes(frontmatter: string): string[] {
  const lines = frontmatter.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith("supersedes:"));
  if (start < 0) return [];
  const inline = lines[start].slice("supersedes:".length).trim();
  if (inline.startsWith("[")) {
    return inline
      .slice(1, inline.endsWith("]") ? -1 : undefined)
      .split(",")
      .map(unquote)
      .filter(Boolean);
  }
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("-")) break;
    const item = unquote(line.slice(1));
    if (item) out.push(item);
  }
  return out;
}

/**
 * The IN-SCOPE goal-AC set of a workspace's goal layer, read exactly as `goal gate AC-1099` reads it,
 * PLUS the write face's own draft arm. TWO coupled readings of the criterion's shape, ONE set:
 *
 *   AC-1075's arm — AC status ∈ {active, achieved} ∧ the AC's GOAL is `active`.
 *   AC-1099's arm — AC status = `draft` ∧ one id in its frontmatter `supersedes` list names a record
 *                   whose status is `achieved`. ⛔ NO requirement on this draft AC's own `goal:` (the
 *                   criterion asks nothing of it) and ⛔ a superseded id with NO record is simply
 *                   "not in the set" — it does not make any carrier unreadable.
 *   AC-1075's DRAFT arm (the write face's widening, ⛔ not part of any criterion's population) —
 *                   AC status = `draft`, by status alone. The write face may be WIDER than the
 *                   criteria it enforces (it writes a LINK; a criterion only counts a population),
 *                   and the direction that would be wrong is the other one: a write face NARROWER
 *                   than a criterion would let a carrier through that the criterion then reports
 *                   as unowned. This arm is what covers the defect AC-1075's criterion was born
 *                   from: the in-scope set GROWS AFTER FILING (`draft → active` is a goal-store
 *                   write, not a task write), so a creation-time judgment that only reads the
 *                   criterion's own statuses cannot see a draft the task names today. AC-1099's arm
 *                   is a strict subset of this one; it stays because it is AC-1099's own reading.
 *
 * Three states, never two:
 *
 *   `evaluated:false` — the carrier DIRECTORY could not be read (missing / unreadable). ⛔ NOT the
 *                       same value as "there are no in-scope ACs" (硬规则 3b).
 *   `unreadable`      — carrier files that could not be read or carry no `id` line. The rest of the
 *                       set is still a real reading; these are REPORTED rather than silently treated
 *                       as "not in scope".
 *   `ids`             — the in-scope ids. An ACTIVE/ACHIEVED AC whose GOAL carrier is missing or is
 *                       not `active` is NOT here — that is the criterion's own "not in the set" (not
 *                       `unreadable`). A `draft` AC IS here regardless of its `goal:` (see the arm).
 */
export function acInScopeIds(goalDir: string | null | undefined): {
  evaluated: boolean;
  ids: string[];
  unreadable: string[];
} {
  if (!goalDir) return { evaluated: false, ids: [], unreadable: [] };
  let entries: string[];
  try {
    entries = fs.readdirSync(goalDir);
  } catch {
    return { evaluated: false, ids: [], unreadable: [] };
  }
  const unreadable: string[] = [];
  const readCarrier = (f: string): string | null => {
    try {
      return fs.readFileSync(path.join(goalDir, f), "utf8");
    } catch {
      unreadable.push(f);
      return null;
    }
  };
  // Sorted so the reading (and the id list a refusal names) is deterministic across filesystems.
  const sorted = [...entries].sort();
  // Pass 1 — the ACTIVE GOAL set (the criterion's `activeGoals`).
  const activeGoals = new Set<string>();
  for (const f of sorted.filter((e) => GOAL_CARRIER_FILE_RE.test(e))) {
    const text = readCarrier(f);
    if (text === null) continue;
    const id = (text.match(GOAL_ID_LINE_RE) || [])[1];
    if (!id) {
      unreadable.push(f);
      continue;
    }
    if ((text.match(GOAL_STATUS_LINE_RE) || [])[1] === "active") activeGoals.add(id);
  }
  // Pass 2 — the ACs in scope through AC-1075's arm, i.e. the criterion's `inScope` predicate — and,
  // in the same walk, every AC record's (status, supersedes) pair, because AC-1099's arm has to know
  // the status of a target the draft AC may appear BEFORE alphabetically.
  const ids = new Set<string>();
  const records = new Map<string, { status: string | undefined; supersedes: string[] }>();
  for (const f of sorted.filter((e) => AC_CARRIER_FILE_RE.test(e))) {
    const text = readCarrier(f);
    if (text === null) continue;
    const id = (text.match(AC_ID_LINE_RE) || [])[1];
    if (!id) {
      unreadable.push(f);
      continue;
    }
    const status = (text.match(AC_STATUS_LINE_RE) || [])[1];
    const frontmatter = frontmatterOf(text);
    records.set(id, { status, supersedes: frontmatter === null ? [] : readSupersedes(frontmatter) });
    // AC-1075's DRAFT arm — by STATUS alone. ⛔ Returns before the `goal:` reading below, because
    // asking a draft's GOAL (and that GOAL's status) for permission is exactly the second, mutable
    // input this arm exists to avoid: `draft → active` is a goal-store write that never reaches this
    // write face, so a creation-time judgment can only see the draft as it is TODAY.
    if (status === AC1075_DRAFT_STATUS) {
      ids.add(id);
      continue;
    }
    if (!AC1075_AC_STATUSES.has(status ?? "")) continue;
    const goal = (text.match(AC_GOAL_LINE_RE) || [])[1];
    // GOAL missing from the map ⇒ out of scope, exactly as the criterion reads it.
    if (!goal || !activeGoals.has(goal)) continue;
    ids.add(id);
  }
  // Pass 3 — AC-1099's arm: a `draft` AC that supersedes an `achieved` RECORD is in scope too. Its own
  // `goal:` is deliberately NOT consulted (the criterion has no such clause). A named target with no
  // record is "not in the set" — ⛔ it never degrades this reading to not-evaluated.
  for (const [id, record] of records) {
    if (record.status !== AC1099_SUPERSEDER_STATUS) continue;
    if (record.supersedes.some((target) => records.get(target)?.status === AC1099_TARGET_STATUS)) ids.add(id);
  }
  return { evaluated: true, ids: [...ids], unreadable };
}

// ── the two SCOPE VALUES of the one judge ─────────────────────────────────────────────────────────

/** The axes on which AC-1001 and AC-1075 differ — the judgment itself is shared. */
export interface GoalAcWriteScope {
  /** task statuses in which a missing `goal_ac` is a violation. */
  statuses: ReadonlySet<string>;
  /** whether a body-level `**PARKED**` line exempts the task (AC-1001 says yes, AC-1075 says no). */
  exemptParked: boolean;
}

/** AC-1001's scope — byte-for-byte the semantics this module had before AC-1075 existed. */
export const AC1001_SCOPE: GoalAcWriteScope = { statuses: QUEUED_STATUSES, exemptParked: true };

/** AC-1075's scope — queued PLUS human-held, and PARKED is not an exemption. */
export const AC1075_SCOPE: GoalAcWriteScope = { statuses: AC1075_TASK_STATUSES, exemptParked: false };

/**
 * The judge's second argument: a scope value plus the caller's in-scope AC reading. `acIds: null`
 * means the reading was NOT evaluated (⛔ a distinguishable value, not "no ACs in scope").
 */
export interface GoalAcJudgeOptions extends GoalAcWriteScope {
  acIds: readonly string[] | null;
}

/** A task candidate at the AC-1001 write face: the content a CREATION is about to serialize. */
export interface GoalAcCreateCandidate {
  title?: unknown;
  status?: unknown;
  body?: unknown;
  goal_ac?: unknown;
  /** the workspace's in-scope goal-AC ids for AC-1001's reading; `null` = not evaluated.
   *  (The one caller that wants AC-1075's reading passes `acIds` in the SCOPE argument instead.) */
  activeAcs?: readonly string[] | null;
}

export interface GoalAcOnCreateVerdict {
  action: "allow" | "derive" | "reject";
  /** the `goal_ac` the writer must persist — only set on `derive` (and echoed on a declared allow). */
  goal_ac?: string;
  /** attributable: says WHICH arm produced the verdict (the criterion's own predicate, no extra). */
  why: string;
}

/**
 * AC-1001 / AC-1075 at the write face — the criterion's predicate and nothing more (⛔ neither
 * stricter nor looser). Pure: every axis is supplied by the caller, so both values of each are
 * directly testable.
 *
 *  1. in-scope status (AC-1001: `todo`/`ready`; AC-1075: `todo`/`ready`/`needs-human`) ∧ not PARKED
 *     (when the scope exempts PARKED) ∧ title names in-scope AC(s) ∧ no `goal_ac`:
 *       exactly ONE in-scope id ⇒ `derive` (self-service, but never silent — the caller logs);
 *       TWO OR MORE             ⇒ `reject` (never guess — the same "0 or ≥2 is not a derivation"
 *                                  rule `goalAcFromEvidenceKey` already follows).
 *  2. everything else ⇒ `allow`, no field touched: title names only out-of-scope ACs; status is not
 *     in this scope's set; body is PARKED **and this scope exempts it**; `goal_ac` already declared
 *     (never overwritten); the in-scope AC set was not evaluated (`null` — allowed with a
 *     distinguishable `why`, ⛔ not "no AC in scope").
 *
 * `scope` defaults to AC-1001's own scope with the candidate's `activeAcs` reading, so every
 * pre-AC-1075 call site keeps its exact semantics; AC-1075's caller passes `{...AC1075_SCOPE,
 * acIds}`. ⛔ One judge, two scope values — the alternative (a second copy of this function for the
 * wider scope) is how the two readings would drift apart.
 */
export function judgeGoalAcOnCreate(
  candidate: GoalAcCreateCandidate,
  scope: GoalAcJudgeOptions = { ...AC1001_SCOPE, acIds: candidate.activeAcs ?? null },
): GoalAcOnCreateVerdict {
  if (hasGoalAc(candidate)) {
    return { action: "allow", goal_ac: String(candidate.goal_ac).trim(), why: "goal_ac is already declared — the write never overwrites what the author put there" };
  }
  const status = typeof candidate.status === "string" ? candidate.status : String(candidate.status ?? "");
  if (!scope.statuses.has(status)) {
    return { action: "allow", why: `status "${status}" is not in this scope's judged statuses (${[...scope.statuses].join("/")}) — the ownership reading only asks this of work not yet being served` };
  }
  const body = typeof candidate.body === "string" ? candidate.body : "";
  if (scope.exemptParked && body.split("\n").some((l) => l.trim().startsWith("**PARKED**"))) {
    return { action: "allow", why: "the body is PARKED and this scope exempts parked tasks — a parked task is not being served, so it cannot be read as its AC's live owner" };
  }
  if (scope.acIds === null) {
    return { action: "allow", why: "not-evaluable: the in-scope goal-AC set could not be read, so nothing is asserted about this title (⛔ not the same as \"no in-scope AC\")" };
  }
  const inScope = new Set(scope.acIds.map(String));
  const title = typeof candidate.title === "string" ? candidate.title : "";
  const named = [...new Set(title.match(AC_ID_TOKEN_RE) ?? [])].filter((id) => inScope.has(id));
  if (named.length === 0) {
    return { action: "allow", why: "the title names no in-scope goal AC" };
  }
  if (named.length === 1) {
    return {
      action: "derive",
      goal_ac: named[0],
      why: `the title names exactly one in-scope goal AC (${named[0]}) and no goal_ac was declared`,
    };
  }
  return {
    action: "reject",
    why:
      `its title names ${named.length} different in-scope goal ACs (${named.join(", ")}) but declares no ` +
      `top-level \`goal_ac\`. AC ownership must be unambiguous: a task may claim exactly ONE AC, and ` +
      `this judgment never guesses between them (0 or ≥2 is not a derivation). Fix: pass an explicit ` +
      `\`goal_ac: AC-<n>\` naming the ONE AC this task serves (via \`task_write\`'s goal_ac field or ` +
      `\`task edit --goal-ac\`), then file again — or retitle so only that AC is named.`,
  };
}

