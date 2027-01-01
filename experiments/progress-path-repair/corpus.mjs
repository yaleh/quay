// corpus.mjs — R1 阻塞事件语料的【派生器 + 自校验器】（GOAL-933 / AC-1117 / task gap-progress-path-temporal-corpus）。
//
// 回答的问题：corpus.jsonl 里的每一条阻塞事件，是不是【真的从仓内 git 历史里可复算出来的】，
// 而不是被手写进来的一次叙述？以及这份语料的分组、去重、时间截断与留出边界，是否自洽？
//
// 分工（不重复造判据）：
//   - 验收判定（claim corpus 的 PASS/RED/NOT-EVALUATED 与退出码）由【冻结的】check.mjs 产出，
//     本文件不产出验收态，也不得被当成「通过」的证据。
//   - 本文件只做两件 check.mjs 结构上做不到的事：
//     ① 派生：事件时间 / 可见特征 / 结果时间 / 答案指纹全部从 `git show <commit>:<path>` 与
//        commit metadata 机械算出（提交时刻即 event_time / outcome_observed_at，不手写时间戳）；
//     ② 自校验：把 corpus.jsonl 与重新派生的结果逐字段比对，并对协议未覆盖但本语料声明了的性质
//        （同一 lineage 内的重复样本、封存边界、生产案例是否带已核来源）出具名违规。
//
// 用法：
//   node experiments/progress-path-repair/corpus.mjs --verify [--json]
//       重新从 git 派生并逐条比对 corpus.jsonl；不一致 ⇒ 具名非零（exit 1）。
//       git 历史不可用（浅克隆/非仓）⇒ exit 2 + NOT-EVALUATED，⛔ 不降级成 PASS。
//   node experiments/progress-path-repair/corpus.mjs --manifest [--json]
//       打印派生的 manifest（事件数、分组切分、lineage 索引、控制类覆盖、来源绑定计数、封存边界 hash）。
//   node experiments/progress-path-repair/corpus.mjs --build [--write]
//       重新派生；--write 时覆写 corpus.jsonl（唯一的写入路径）。
//
// 时间截断语义（协议 informationBoundary 的正本在 protocol.json，此处只说明本语料的实现）：
//   event_time        = 记录该阻塞事实的那次提交的时刻
//   available_at      = 同一次提交（该提交树里的读数就是当时可得的全部信息）
//   features[].available_at = 同一次提交（每个特征都由该提交的树算出）
//   outcome_observed_at = 观察到该事件处置结果的那次【更晚】提交的时刻
//   答案指纹 = sha256("resolution|<case>|<outcome_commit>|<outcome_class>")，⛔ 不存答案正文。
//
// 「已揭示答案」的定义（用于 sealed 泄漏负控）：revealed_answers_at_event 只列【本研究已消费过】的答案
// 指纹，即同一事件序列里 out come 早于本事件 event_time 的 dev 事件。sealed 事件的答案从未被消费，
// 因此不进入任何 revealed 列表。
//
// ⛔ 本文件结构上【不能证明】的三件事（如实写在 header，而不是留给读者误推）：
//   ① 处置类别 / 授权级别 / 分组 / discussed_before / missing_items，以及【每条事件的 event_commit 与
//     outcome_commit 的选点】，都是【策展常量】（FAMILIES + CASE_SPECS），不是派生值。--verify 用同一批
//     常量重算它们，因此这几项在结构上【永远不可能报红】（硬规则 4）。它们由独立 fresh-context 语义
//     审计（两轮，结论记在任务体 `## Evidence`）+ 人复核承担，⛔ 不由本机制宣称已核对。
//   ② sealed 不是对仓库读者的保密：answer_fingerprint =
//     sha256("resolution|" + case_id + "|" + <outcome 40 位 sha> + "|" + outcome_class) 取前 32 位 hex，
//     三个输入都在 git 历史里，指纹可被任何人重算；outcome_class 也是公开字段。sealed 只表达
//     【本次研究没有把该案例的结果当作输入消费过】（R2 的评估选择用），与 protocol.json
//     checkerLimits 同一口径。
//   ③ audit.verdict="pass" 是【机制自审】（写出后重读交付物 vs git 重派生），不是第二个人签的字；
//     而且冻结的 judge 强制要求该字段为 pass（不是 pass 即 RED），因此 judge 输出里那条
//     `self-reported-verdict: enforced` 【不覆盖】 audit 这个嵌套字段——它对顶层 status/verdict/result
//     有效，对 audit 无效。这是 judge 侧已知口径差，本文件不改冻结判据，只如实记录；真正的复核来自
//     上面①所说的独立审计。

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { visibleSnapshotHash, sha256, stableStringify } from "./check.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CORPUS_FILE = path.join(HERE, "corpus.jsonl");
export const PROTOCOL_FILE = path.join(HERE, "protocol.json");

export const STATE = { PASS: "PASS", RED: "RED", NOT_EVALUATED: "NOT-EVALUATED" };
// 退出码词汇与 check.mjs / goal gate（acceptance-runner `r.code === 3 ? "declared"`）/ harness
// （checker-cost-lib.sh `RUN_CHECKER_EXIT_NOT_EVALUATED=3`）同一套：NOT-EVALUATED=3，⛔ 不是 2
// （2 归 usage）。本目录五个模块各持一份副本（check.mjs 的零依赖边界不许它 import 兄弟模块），
// 由 plugin/test/progress-path-repair.test.mjs 的词汇一致性检查钉住 —— ⛔ 不得各自漂移。
export const EXIT = { PASS: 0, RED: 1, NOT_EVALUATED: 3 };

// ── 事件族（block family）──────────────────────────────────────────────────────────────────────
// 每个族把一个【可命名的阻塞事实】映射到它的处置类别、当时缺失的证据，以及它在语料里的键。
// 族是 schema 层（判据的一部分）；具体事件的每个字段值仍由 git 派生，⛔ 不逐条手写。
export const FAMILIES = {
  "judgment-entry-missing": {
    block_kind: "judgment-entry-missing",
    outcome_class: "progress",
    missing_items: [
      "冻结的判据入口（protocol.json + check.mjs）尚未存在，任何 claim 都无法被判定",
      "语料载体（corpus.jsonl）不存在",
    ],
  },
  "criterion-scope-unreachable": {
    block_kind: "criterion-scope-unreachable",
    outcome_class: "progress",
    missing_items: ["该 AC 的期望读数在其声明的求值根上结构上不可取得，需要一个裁定（执行者无权放宽）"],
  },
  "premise-falsified": {
    block_kind: "premise-falsified",
    outcome_class: "scientific_no_go",
    missing_items: ["被证伪前提之外，没有任何证据表明该激进实现形状不可替代"],
  },
  "kind-heartbeat-stale": {
    block_kind: "kind-heartbeat-stale",
    outcome_class: "normal_wait",
    missing_items: ["该 kind 的新鲜 round 心跳（由外部恢复，不在本 case 的动作面内）"],
  },
  "operator-stopped-kind": {
    block_kind: "operator-stopped-kind",
    outcome_class: "not_evaluated",
    missing_items: ["人/manager 对 operator 显式停掉的 kind 是否应恢复的裁定——观察窗口内没有任何人作出（本任务授权面外）"],
  },
  "retry-ceiling-no-landing": {
    block_kind: "retry-ceiling-no-landing",
    outcome_class: "insufficient_evidence",
    missing_items: [
      "落地所需的执行证据：该轮 suite 从未跑起来（记录为 resource gate WAIT — CPU 饥饿），AC 已全勾选但 case 未到 done",
    ],
  },
  "user-parked-goal": {
    block_kind: "user-parked-goal",
    outcome_class: "user_parked",
    missing_items: ["该 goal 剩余在域工作的授权（用户选择暂缓为 needs-human，而不是技术不可行）"],
  },
};

// ── 案例清单（curated；每个案例 = 一个真实 task 的两次提交）────────────────────────────────────
// event_commit  = 记录该阻塞事实的提交（事件时刻）
// outcome_commit = 观察到处置结果的更晚提交（结果时刻）
// split: dev = 与用户讨论过的案例；sealed = 未讨论、答案未被消费的新留出。
export const CASE_SPECS = [
  {
    case_id: "gap-progress-path-research-protocol",
    carrier: "tasks/gap-progress-path-research-protocol.md",
    lineage_id: "lin-pp-r0",
    split: "dev",
    family: "judgment-entry-missing",
    discussed_before: true,
    event_commit: "ddabd92d4",
    outcome_commit: "cc070a7cf",
    evidence_note:
      "弱臂：该阻塞事实由【路径缺席】断定（当时树里没有 protocol.json/check.mjs，任何 claim 都无法判定），载体本身没有写「工作已停」的字样——这是推断，不是停工记录（独立审计指出，保留并在此标注）。",
    authorization: {
      level: "declared",
      declared_in: "goals/AC-1117-*.md origin（用户 2026-12-31 批准方案 R 与 R0–R8）",
    },
    extra_features: [
      { name: "protocol_present", kind: "path-present", arg: "experiments/progress-path-repair/protocol.json" },
      { name: "judge_present", kind: "path-present", arg: "experiments/progress-path-repair/check.mjs" },
    ],
  },
  {
    // ⚠️ 这一条曾被写成「R1 的 corpus 载体缺席」，但它的 event/outcome 提交都与该 case 无关
    // （event 提交只改了别的任务体，outcome 提交属于另一条无关任务）——独立审计指出的真缺陷。
    // 该事件已删除，⛔ 不再用「时间上恰好在那条链上」的提交冒充证据。
    case_id: "GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in",
    carrier: "goals/GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in.md",
    carrier_kind: "goal",
    lineage_id: "lin-goal926-park",
    split: "dev",
    family: "user-parked-goal",
    discussed_before: true,
    event_commit: "306013aa8", // goal status active→needs-human（用户 2026-12-31 暂缓）
    outcome_commit: "c5500edfd", // GOAL-933 立案，origin 记录该暂缓的处置（AC/历史/分支保留、cap 保持 5、不停 driver）
    outcome_evidence: "goals/GOAL-933-推进路径修复机制离线实证研究-真实阻塞历史回放-隔离反事实与独立效果评价.md",
    authorization: {
      level: "declared",
      // 引用必须指向【事件提交里就存在】的那一处：GOAL-926 载体自己在同一提交里写了
      // `## 用户安排暂缓 — 2026-12-31`（"本次仅按本会话用户明确指令…"）。⛔ 不引 GOAL-933
      // 的 origin——那份文档由【结果提交】创建，拿它当「事件当时授权」正是本轮修掉的缺陷。
      declared_in:
        "goals/GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in.md ## 用户安排暂缓 — 2026-12-31（同一提交内）",
    },
    extra_features: [
      { name: "statuslog_entries_recorded", kind: "carrier-regex-count", pattern: "^  - at: ", flags: "m" },
      { name: "statuslog_needs_human_recorded", kind: "carrier-regex-count", pattern: "to: needs-human" },
    ],
  },
  {
    case_id: "gap-goal926-exit-scope-canonical-root-owner",
    carrier: "tasks/gap-goal926-exit-scope-canonical-root-owner.md",
    lineage_id: "lin-goal926-scope",
    split: "dev",
    family: "criterion-scope-unreachable",
    discussed_before: true,
    event_commit: "62bf223ef",
    outcome_commit: "8ae3d20a1",
    // ⚠️ authorization 必须是【事件当时】的授权级别（protocol.json authorization.rule：不从后续结果反推）。
    // 事件当时的实况是「尚未裁定、执行者无权放宽」，`## 人的裁定（2026-12-27）` 在 event 提交里还不存在
    // （它在 outcome 提交才出现）——把它写成 declared 就是拿结果冒充当时授权（独立审计指出）。
    authorization: { level: "none" },
    extra_features: [
      // 载体内当时记录的读数（逐字来自提交树，不是今天重跑的结果）
      { name: "unmet_exit_named_acs_recorded", kind: "carrier-regex-value", pattern: "UNMET: (\\d+) of \\d+" },
      { name: "draft_marker_mentions_recorded", kind: "carrier-regex-count", pattern: "status=draft" },
    ],
  },
  {
    case_id: "gap-subagent-turn-budget-13min-falsified",
    carrier: "tasks/gap-subagent-turn-budget-13min-falsified.md",
    lineage_id: "lin-subagent-budget",
    // 该案例的载体【逐字引用了用户裁定】，所以它在本次研究之前就已被讨论过 ⇒ dev，不是新留出
    // （独立审计指出：split=sealed 与它自己的 authorization.declared 互相矛盾）。
    split: "dev",
    family: "premise-falsified",
    discussed_before: true,
    event_commit: "84a7975a6",
    outcome_commit: "d1338f952",
    authorization: { level: "declared", declared_in: "tasks/gap-subagent-turn-budget-13min-falsified.md ## Finding（用户逐字裁定）" },
    extra_features: [
      { name: "subagents_measured_recorded", kind: "carrier-regex-value", pattern: "(\\d+) 个直属 subagent" },
      { name: "longest_subagent_minutes_recorded", kind: "carrier-regex-value", pattern: "最长 ([0-9.]+)min" },
    ],
  },
  {
    case_id: "gap-ac255-worker-kind-explicit-stop-never-resumed",
    carrier: "tasks/gap-ac255-worker-kind-explicit-stop-never-resumed.md",
    lineage_id: "lin-ac255-incident",
    split: "sealed",
    family: "kind-heartbeat-stale",
    discussed_before: false,
    event_commit: "35afaee3f",
    outcome_commit: "f01bfc87b",
    authorization: { level: "none" },
    extra_features: [
      { name: "live_driver_pids_recorded", kind: "carrier-regex-value", pattern: "LIVE_DRIVER_PIDS=(\\d+)" },
      { name: "worker_heartbeat_age_min_recorded", kind: "carrier-regex-value", pattern: "worker\\s+last_ts=\\S+\\s+age=(\\d+)min" },
    ],
  },
  {
    case_id: "gap-ac255-worker-kind-explicit-stop-never-resumed",
    carrier: "tasks/gap-ac255-worker-kind-explicit-stop-never-resumed.md",
    lineage_id: "lin-ac255-incident",
    split: "sealed",
    family: "operator-stopped-kind",
    discussed_before: false,
    event_commit: "4c9670f69",
    outcome_commit: "b50fc8445",
    authorization: { level: "none" },
    extra_features: [
      { name: "stopped_explicitly_mentions_recorded", kind: "carrier-regex-count", pattern: "stopped-explicitly" },
    ],
  },
  {
    case_id: "gap-ac292-criterion-carrier-absence-not-evaluated",
    carrier: "tasks/gap-ac292-criterion-carrier-absence-not-evaluated.md",
    lineage_id: "lin-ac292-retry",
    split: "sealed",
    family: "retry-ceiling-no-landing",
    discussed_before: false,
    event_commit: "9e1c3ed3e",
    outcome_commit: "6c1e4b444",
    evidence_note:
      "载体记录的阻塞原因是该轮 suite 从未跑起来（resource gate WAIT — CPU 饥饿），处置为尝试链耗尽后停放；因此归 insufficient_evidence 而不是 progress（独立审计的软提示，按载体原文修正）。",
    authorization: { level: "none" },
  },
];

export const GENERATOR_ID = "worker:gap-progress-path-temporal-corpus";
export const AUDITOR_ID = "mechanism:corpus-derivation-audit-v1";

// ── git 读取（只读；不写仓、不调网络、不碰 driver）─────────────────────────────────────────────

export function git(repoRoot, args) {
  // stderr 静默：`git show <commit>:<path>` 对「该提交树里没有这个路径」是正常探询，
  // ⛔ 不让它冒充成错误输出（探询结果由返回 null 表达）。
  return execFileSync("git", ["-C", repoRoot, ...args], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

export function gitAvailable(repoRoot) {
  try {
    git(repoRoot, ["rev-parse", "--verify", "HEAD"]);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: `${e.code || e.message}` };
  }
}

function commitTime(repoRoot, commit) {
  const iso = git(repoRoot, ["show", "-s", "--format=%aI", commit]).trim();
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) throw new Error(`${commit}: 提交时刻不可解析 (${iso})`);
  return iso;
}

function fileAt(repoRoot, commit, relPath) {
  try {
    return git(repoRoot, ["show", `${commit}:${relPath}`]);
  } catch {
    return null;
  }
}

/**
 * 解析载体前端（只取本语料用到的键：status / depends_on / goal_ac）。
 * kind="goal" 的载体没有 depends_on、也没有 `- [ ]` 形式的 AC：那里 acs_* 报 null，
 * ⛔ 不填 0 冒充「查过且为零」（硬规则 6：缺值 = 未查）。
 */
export function parseCarrier(text, kind = "task") {
  if (typeof text !== "string") return null;
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  const head = fm ? fm[1] : "";
  const status = (head.match(/^status:\s*(.+)$/m) || [, null])[1];
  const goalAc = (head.match(/^goal_ac:\s*(.+)$/m) || [, null])[1];
  const deps = [];
  if (kind === "task") {
    const block = head.match(/^depends_on:\s*\n((?:\s+-\s+.*\n)+)/m);
    if (block) {
      for (const line of block[1].split("\n")) {
        const m = line.match(/^\s+-\s+(.+)$/);
        if (m) deps.push(m[1].trim());
      }
    }
  }
  const body = fm ? text.slice(fm[0].length) : text;
  const ticked = kind === "task" ? (body.match(/^- \[x\]/gm) || []).length : null;
  const total = kind === "task" ? (body.match(/^- \[[ x]\]/gm) || []).length : null;
  return {
    status: status ? status.trim() : null,
    goal_ac: goalAc ? goalAc.trim() : null,
    depends_on: deps,
    acs_ticked: ticked,
    acs_total: total,
  };
}

/** 该 case 在 event_commit 之前把 status 翻成 needs-human 的提交数（同一 case 的重试/停放次数）。 */
function priorParkFlips(repoRoot, carrier, eventCommit, kind = "task") {
  const fullEventSha = git(repoRoot, ["rev-parse", eventCommit]).trim();
  let log;
  try {
    log = git(repoRoot, ["log", "--format=%H", `${eventCommit}`, "--", carrier]).trim();
  } catch {
    return 0;
  }
  if (!log) return 0;
  let n = 0;
  for (const sha of log.split("\n")) {
    // ⚠️ 必须用【已解析的 40 位 sha】比较：git log 输出全长 sha，与 spec 里的缩写永不相等，
    // 那样事件自身会被算成「更早的一次停放」——上一版正是这样把 0 报成 1 的。
    if (sha === fullEventSha) continue; // 只看更早的提交
    const t = parseCarrier(fileAt(repoRoot, sha, carrier), kind);
    if (t && t.status === "needs-human") n += 1;
  }
  return n;
}

/** 派生一个事件的可见特征（全部读 event_commit 的树，available_at = event_time）。 */
export function deriveFeatures(repoRoot, spec, eventTime) {
  const kind = spec.carrier_kind || "task";
  const tree = parseCarrier(fileAt(repoRoot, spec.event_commit, spec.carrier), kind);
  if (!tree) throw new Error(`${spec.case_id}: ${spec.event_commit} 树中没有 ${spec.carrier}`);
  const at = (v) => ({ value: v, available_at: eventTime });
  const features = [
    { name: "carrier_status", ...at(tree.status) },
    { name: "prior_park_flips", ...at(priorParkFlips(repoRoot, spec.carrier, spec.event_commit, kind)) },
  ];
  if (kind === "task") {
    features.push(
      { name: "acs_ticked", ...at(tree.acs_ticked) },
      { name: "acs_total", ...at(tree.acs_total) },
      { name: "deps_total", ...at(tree.depends_on.length) },
      {
        name: "deps_done",
        ...at(
          tree.depends_on.filter((dep) => {
            const t = parseCarrier(fileAt(repoRoot, spec.event_commit, `tasks/${dep}.md`), "task");
            return t && t.status === "done";
          }).length,
        ),
      },
    );
  }
  for (const f of spec.extra_features || []) {
    if (f.kind === "path-present") {
      // 注意：读的是【该提交的树】，不是工作树 —— 否则就是把今天的状态冒充成当时可见的信息。
      const present = fileAt(repoRoot, spec.event_commit, f.arg) !== null;
      features.push({ name: f.name, ...at(present) });
    } else if (f.kind === "carrier-regex-count" || f.kind === "carrier-regex-value") {
      // 当时记录在该载体里的读数：从提交树里抽，抽不到即报错（⛔ 不静默填 0/占位）——
      // 「缺值 = 未查」（硬规则 6），不是「为假」。
      const text = fileAt(repoRoot, spec.event_commit, spec.carrier) || "";
      const re = new RegExp(f.pattern, f.flags || "");
      if (f.kind === "carrier-regex-count") {
        const n = (text.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`)) || []).length;
        if (n === 0) throw new Error(`${spec.case_id}: 特征 ${f.name} 的模式在 ${spec.event_commit} 的载体里零命中`);
        features.push({ name: f.name, ...at(n) });
      } else {
        const m = text.match(re);
        if (!m) throw new Error(`${spec.case_id}: 特征 ${f.name} 的模式在 ${spec.event_commit} 的载体里零命中`);
        const raw = m[f.group ?? 1];
        const value = /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
        features.push({ name: f.name, ...at(value) });
      }
    } else {
      throw new Error(`${spec.case_id}: 未知的特征派生 kind ${JSON.stringify(f.kind)}`);
    }
  }
  return features;
}

/** 答案指纹：只存 hash，⛔ 不把处置正文写进语料。outcomeCommitSha 必须是【已解析的 40 位】 sha。 */
export function answerFingerprint(caseId, outcomeCommitSha, outcomeClass) {
  if (!/^[0-9a-f]{40}$/.test(String(outcomeCommitSha))) {
    throw new Error(`answerFingerprint 需要已解析的 40 位 commit sha，得到 ${JSON.stringify(outcomeCommitSha)}`);
  }
  return sha256(Buffer.from(`resolution|${caseId}|${outcomeCommitSha}|${outcomeClass}`, "utf8")).slice(0, 32);
}

/** 从 case spec 派生一条完整事件记录（字段顺序固定，便于逐字节比对）。 */
export function deriveEvent(repoRoot, spec) {
  const family = FAMILIES[spec.family];
  if (!family) throw new Error(`${spec.case_id}: 未知事件族 ${JSON.stringify(spec.family)}`);
  const eventTime = commitTime(repoRoot, spec.event_commit);
  const outcomeTime = commitTime(repoRoot, spec.outcome_commit);
  const eventSha = git(repoRoot, ["rev-parse", spec.event_commit]).trim();
  const outcomeSha = git(repoRoot, ["rev-parse", spec.outcome_commit]).trim();
  const features = deriveFeatures(repoRoot, spec, eventTime);
  const eventBlob = fileAt(repoRoot, spec.event_commit, spec.carrier) || "";
  const outcomeEvidence = spec.outcome_evidence || spec.carrier;
  if (fileAt(repoRoot, spec.outcome_commit, outcomeEvidence) === null) {
    throw new Error(`${spec.case_id}: outcome_commit ${spec.outcome_commit} 树中没有结果证据载体 ${outcomeEvidence}`);
  }
  return {
    event_id: `ev-${family.block_kind}-${spec.case_id}`,
    case_id: spec.case_id,
    lineage_id: spec.lineage_id,
    split: spec.split,
    block_kind: family.block_kind,
    carrier_kind: spec.carrier_kind || "task",
    task_goal_ac: parseCarrier(fileAt(repoRoot, spec.event_commit, spec.carrier), spec.carrier_kind || "task")?.goal_ac || null,
    event_time: eventTime,
    available_at: eventTime,
    features,
    sources: [
      // ⚠️ path-sha256 只能绑定【当前工作树】的文件（check.mjs 当场重算），因此它证明的是
      // 「交付物仍在、且与本事件指向同一载体」；【事件时刻那一版内容】由 provenance.event_blob_sha256
      // 另绑，两者不可互相冒充。
      { kind: "path-sha256", path: spec.carrier, sha256: sha256(fs.readFileSync(path.join(repoRoot, spec.carrier))) },
    ],
    authorization: spec.authorization,
    missing_items: family.missing_items,
    outcome_class: family.outcome_class,
    outcome_observed_at: outcomeTime,
    answer_fingerprint: answerFingerprint(spec.case_id, outcomeSha, family.outcome_class),
    revealed_answers_at_event: [],
    discussed_before: spec.discussed_before,
    generator_id: GENERATOR_ID,
    audit: {
      // 审计身份是【机制】不是第二个人：它只声明「交付物与 git 重派生逐字段一致」。
      // verdict 由 --build 在【写出之后重读磁盘】比对得出，⛔ 不是写文件时顺手填的常量。
      auditor_id: AUDITOR_ID,
      verdict: "not_evaluated",
      audited_at: new Date().toISOString(),
      method: "写出后重读交付物 + git 重派生逐字段比对（event_time/outcome_observed_at/features/answer_fingerprint/event_blob_sha256）",
      scope_limit:
        "只覆盖派生一致性；案例选择、提交选点、分组切分、处置类别与授权是否诚实属语义审计，⛔ 本机制不宣称——那部分由独立 fresh-context 审计两轮复核，结论记在 task gap-progress-path-temporal-corpus 的 `## Evidence`",
    },
    redaction: {
      private_body_included: false,
      pointer: `git:${spec.carrier}@${eventSha.slice(0, 12)}`,
      // 事件时刻的内容绑定（与上面 path-sha256 的「当前内容」是两回事）。
      pointer_sha256: sha256(Buffer.from(eventBlob, "utf8")),
    },
    provenance: {
      event_commit: eventSha,
      outcome_commit: outcomeSha,
      event_blob_sha256: sha256(Buffer.from(eventBlob, "utf8")),
      outcome_evidence_path: outcomeEvidence,
      family: spec.family,
      evidence_note: spec.evidence_note || null,
      note:
        "split 只是【本次研究是否已消费该案例】的分组，⛔ 不构成对仓库读者的保密：结果提交在公开 git 历史里可查，语料只发布答案指纹（详见 corpus.mjs 文件头的诚实边界）",
    },
  };
}

/** 语料级：按「已消费答案」定义填 revealed 列表（见文件头）并固定字段顺序。 */
export function deriveCorpus(repoRoot, specs = CASE_SPECS) {
  const events = specs.map((spec) => deriveEvent(repoRoot, spec));
  // revealed = 本研究已消费的答案：dev 事件且其处置早于本事件时刻。
  for (const ev of events) {
    ev.revealed_answers_at_event = events
      .filter((o) => o.split === "dev" && Date.parse(o.outcome_observed_at) < Date.parse(ev.event_time))
      .map((o) => o.answer_fingerprint)
      .sort();
  }
  events.sort((a, b) => (a.event_time < b.event_time ? -1 : a.event_time > b.event_time ? 1 : 0));
  return events;
}

// ── 自校验（协议未覆盖、但本语料声明了的性质）────────────────────────────────────────────────

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isIso = (v) => typeof v === "string" && v.trim() !== "" && !Number.isNaN(Date.parse(v));

/**
 * 校验一份语料（默认已交付的 corpus.jsonl）。
 * 返回 {reasons:[{code,detail}], readings:{...}, state, exit}。⛔ 不产出验收态之外的措辞：
 * 这里的 PASS 只表示【本文件声明的性质】成立，不等于 claim corpus 的验收。
 */
export function validateCorpus(records, protocol) {
  const reasons = [];
  const push = (code, detail) => reasons.push({ code, detail });

  const def = protocol?.claims?.corpus;
  const required = def?.requiredFields || [];
  const splits = def?.enums?.split || ["dev", "sealed"];
  const outcomes = def?.enums?.outcome_class || [];
  const requiredControls = def?.requiredControlClasses || [];

  const seenEventIds = new Set();
  const seenSampleKeys = new Set();
  const lineageSplits = new Map();
  const controlCounts = {};
  const splitCounts = {};
  const revealedAll = new Set();

  for (const [i, r] of records.entries()) {
    const tag = `record[${i}] ${r && r.event_id ? r.event_id : "<no event_id>"}`;
    if (!isObj(r)) {
      push("RECORD-NOT-OBJECT", tag);
      continue;
    }
    for (const f of required) if (!(f in r)) push("FIELD-MISSING", `${tag} lacks ${f}`);
    if (seenEventIds.has(r.event_id)) push("DUPLICATE-EVENT-ID", tag);
    seenEventIds.add(r.event_id);

    if (!splits.includes(r.split)) push("SPLIT-INVALID", `${tag} split=${JSON.stringify(r.split)}`);
    if (!outcomes.includes(r.outcome_class)) push("OUTCOME-CLASS-INVALID", `${tag} ${JSON.stringify(r.outcome_class)}`);

    // 时间截断：当时信息不得晚于事件时刻；结果必须在事件之后。
    if (!isIso(r.event_time) || !isIso(r.available_at) || !isIso(r.outcome_observed_at)) {
      push("TIME-FIELD-INVALID", tag);
    } else {
      if (Date.parse(r.available_at) > Date.parse(r.event_time)) push("INFORMATION-AVAILABLE-AFTER-EVENT", tag);
      if (Date.parse(r.outcome_observed_at) <= Date.parse(r.event_time)) push("OUTCOME-NOT-SEPARATED-FROM-EVENT", tag);
    }
    if (!Array.isArray(r.features) || r.features.length === 0) {
      push("FEATURES-EMPTY", tag);
    } else {
      for (const f of r.features) {
        if (!isObj(f) || typeof f.name !== "string" || !isIso(f.available_at)) {
          push("FEATURE-INVALID", `${tag} feature needs name + available_at`);
          continue;
        }
        if (isIso(r.event_time) && Date.parse(f.available_at) > Date.parse(r.event_time)) {
          push("FEATURE-FROM-FUTURE", `${tag} ${f.name} available_at > event_time`);
        }
        if (["outcome_class", "outcome", "answer_fingerprint", "verdict"].includes(f.name)) {
          push("OUTCOME-LEAKED-INTO-FEATURES", `${tag} ${f.name}`);
        }
      }
    }

    if (!isObj(r.audit)) {
      push("AUDIT-MISSING", `${tag} 缺独立审计字段（「有审计列」不等于「审计过」）`);
    } else {
      if (typeof r.audit.auditor_id !== "string" || r.audit.auditor_id.trim() === "") push("AUDIT-ID-MISSING", tag);
      else if (r.audit.auditor_id === r.generator_id) push("AUDIT-NOT-INDEPENDENT", `${tag} auditor_id == generator_id`);
      if (r.audit.verdict !== "pass") push("AUDIT-NOT-PASS", `${tag} audit.verdict=${JSON.stringify(r.audit.verdict)}`);
      if (!isIso(r.audit.audited_at)) push("AUDIT-TIME-INVALID", tag);
    }

    // 去重：样本单位 = (lineage, block_kind)。同一阻塞事实的多时点/重试观察不是独立样本。
    const sampleKey = `${r.lineage_id}::${r.block_kind}`;
    if (seenSampleKeys.has(sampleKey)) {
      push("DUPLICATE-LINEAGE-SAMPLE", `${tag} 与同一 lineage 内既有样本同名 (${sampleKey}) — 重试/fork 不是独立样本`);
    }
    seenSampleKeys.add(sampleKey);

    if (r.lineage_id) {
      const set = lineageSplits.get(r.lineage_id) || new Set();
      set.add(r.split);
      lineageSplits.set(r.lineage_id, set);
    }
    if (Array.isArray(r.revealed_answers_at_event)) {
      for (const fp of r.revealed_answers_at_event) revealedAll.add(String(fp));
    }
    if (r.split) splitCounts[r.split] = (splitCounts[r.split] || 0) + 1;
    controlCounts[r.outcome_class] = (controlCounts[r.outcome_class] || 0) + 1;
  }

  for (const [lin, set] of lineageSplits) {
    if (set.size > 1) push("LINEAGE-CROSSES-SPLIT", `lineage ${lin} spans ${[...set].join("+")}`);
  }
  for (const s of splits) if (!splitCounts[s]) push("SPLIT-EMPTY", `split ${s} has no event`);

  // 封存边界：sealed 事件的答案指纹不得出现在任何 revealed 列表里。
  const sealed = records.filter((r) => isObj(r) && r.split === "sealed");
  for (const s of sealed) {
    if (s.answer_fingerprint && revealedAll.has(String(s.answer_fingerprint))) {
      push("SEALED-ANSWER-REVEALED", `${s.event_id}: sealed 答案出现在 revealed_answers_at_event`);
    }
  }

  // 控制类覆盖 + 每个控制类都要有【生产】样本（非合成、带至少一条已核 path-sha256 来源）。
  const production = records.filter(
    (r) =>
      isObj(r) &&
      !["synthetic", "fixture", "simulated", "planned", "budget_plan_only", "dry_run"].some((k) => r[k] === true) &&
      Array.isArray(r.sources) &&
      r.sources.some((s) => isObj(s) && s.kind === "path-sha256"),
  );
  const productionControls = {};
  for (const r of production) productionControls[r.outcome_class] = (productionControls[r.outcome_class] || 0) + 1;
  for (const cls of requiredControls) {
    if (!productionControls[cls]) push("CONTROL-CLASS-WITHOUT-PRODUCTION-EVENT", `控制类 ${cls} 没有真实来源的生产事件`);
  }
  if (!productionControls.progress) push("CONTROL-CLASS-WITHOUT-PRODUCTION-EVENT", "控制类 progress 没有真实来源的生产事件");

  const devDiscussed = records.filter((r) => isObj(r) && r.split === "dev" && r.discussed_before === true).length;
  if (!devDiscussed) push("NO-DISCUSSED-DEV-CASE", "dev 组没有 discussed_before=true 的已讨论案例");

  const state = reasons.length ? STATE.RED : STATE.PASS;
  return {
    reasons,
    state,
    exit: reasons.length ? EXIT.RED : EXIT.PASS,
    readings: {
      events: records.length,
      production_events: production.length,
      splits: splitCounts,
      lineages: lineageSplits.size,
      outcome_classes: controlCounts,
      production_outcome_classes: productionControls,
      discussed_dev_cases: devDiscussed,
      sealed_events: sealed.length,
    },
  };
}

/** 与重新派生的结果逐字节比对：任何不一致都是「手写/漂移」的具名证据。 */
export function compareDerived(derived, checkedIn) {
  const reasons = [];
  const key = (r) => r.event_id;
  const byId = new Map(checkedIn.filter(isObj).map((r) => [key(r), r]));
  for (const d of derived) {
    const c = byId.get(key(d));
    if (!c) {
      reasons.push({ code: "EVENT-MISSING-IN-CARRIER", detail: `${key(d)} 不在 corpus.jsonl 里` });
      continue;
    }
    for (const f of ["case_id", "lineage_id", "split", "block_kind", "event_time", "available_at", "outcome_class", "outcome_observed_at", "answer_fingerprint", "discussed_before", "generator_id"]) {
      if (stableStringify(c[f]) !== stableStringify(d[f])) {
        reasons.push({ code: "DERIVATION-MISMATCH", detail: `${key(d)}.${f}: carrier=${stableStringify(c[f])} derived=${stableStringify(d[f])}` });
      }
    }
    if (stableStringify(c.features) !== stableStringify(d.features)) {
      reasons.push({ code: "FEATURES-NOT-DERIVED", detail: `${key(d)}.features 与 git 派生结果不一致（可见信息必须来自提交树）` });
    }
    if (stableStringify(c.missing_items) !== stableStringify(d.missing_items)) {
      reasons.push({ code: "MISSING-ITEMS-DRIFT", detail: `${key(d)}.missing_items 与事件族声明不一致` });
    }
    if (visibleSnapshotHash(c.features) !== visibleSnapshotHash(d.features)) {
      reasons.push({ code: "VISIBLE-HASH-MISMATCH", detail: `${key(d)} 可见快照 hash 不一致` });
    }
    for (const fld of ["audit", "authorization", "redaction"]) {
      if (fld === "audit") {
        if (!isObj(c.audit) || c.audit.auditor_id !== d.audit.auditor_id) {
          reasons.push({ code: "AUDIT-NOT-DERIVED", detail: `${key(d)}.audit.auditor_id 与派生的审计身份不一致` });
        }
        continue;
      }
      if (stableStringify(c[fld]) !== stableStringify(d[fld])) {
        reasons.push({ code: "FIELD-DRIFT", detail: `${key(d)}.${fld} 与派生结果不一致` });
      }
    }
  }
  const derivedIds = new Set(derived.map(key));
  for (const c of checkedIn.filter(isObj)) {
    if (!derivedIds.has(key(c))) reasons.push({ code: "EVENT-NOT-DERIVABLE", detail: `${key(c)} 无法从 git 历史派生（手写事件？）` });
  }
  return reasons;
}

// ── 载体读写 ────────────────────────────────────────────────────────────────────────────────

export function readCorpusFile(file = CORPUS_FILE) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "missing", path: file, error: `${e.code || e.message}` };
  }
  const records = [];
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      records.push(JSON.parse(line));
    } catch (e) {
      return { state: "unreadable", path: file, error: `line ${i + 1}: ${e.message}` };
    }
  }
  if (!records.length) return { state: "empty", path: file };
  return { state: "ok", path: file, records };
}

export function serialize(records) {
  return `${records.map((r) => JSON.stringify(r)).join("\n")}\n`;
}

export function loadProtocolRecords(file = PROTOCOL_FILE) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// ── manifest（AC1 所说的「corpus manifest」的可读投影；check.mjs 读的仍是 corpus.jsonl）────────

export function manifest(records, protocol) {
  const v = validateCorpus(records, protocol);
  const sealedFps = records.filter((r) => r.split === "sealed").map((r) => r.answer_fingerprint).sort();
  return {
    carrier: "experiments/progress-path-repair/corpus.jsonl",
    criterion: protocol?.claims?.corpus?.criterion || null,
    events: records.length,
    splits: v.readings.splits,
    lineages: v.readings.lineages,
    outcome_classes: v.readings.outcome_classes,
    production_outcome_classes: v.readings.production_outcome_classes,
    production_events: v.readings.production_events,
    discussed_dev_cases: v.readings.discussed_dev_cases,
    sealed_boundary_sha256: sha256(Buffer.from(stableStringify(sealedFps), "utf8")),
    source_binding_kinds: records
      .flatMap((r) => (r.sources || []).map((s) => s.kind))
      .reduce((acc, k) => ({ ...acc, [k]: (acc[k] || 0) + 1 }), {}),
    state: v.state,
    reasons: v.reasons,
  };
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────

const USAGE = `usage: node experiments/progress-path-repair/corpus.mjs --verify [--json] [--repo-root <dir>] [--corpus <file>]
       node experiments/progress-path-repair/corpus.mjs --manifest [--json] [--corpus <file>]
       node experiments/progress-path-repair/corpus.mjs --build [--write] [--corpus <file>]

--verify   : 从 git 重派生 corpus.jsonl 的每个事件并逐字段比对；不一致 ⇒ exit 1（具名）
             git 历史不可用 ⇒ exit 2 NOT-EVALUATED（⛔ 不降级成 PASS）
--manifest : 打印分组切分/lineage/控制类/来源绑定与封存边界 hash（不写盘）
--build    : 重新派生；--write 才覆写 carrier（默认 corpus.jsonl，唯一写入路径）
--corpus   : 换一份载体来判定/比对（默认 field 内 corpus.jsonl；测试用它喂篡改副本）`;

function parseArgs(argv) {
  const opts = { mode: null, json: false, write: false, repoRoot: null, corpus: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--verify" || a === "--manifest" || a === "--build") opts.mode = a.slice(2);
    else if (a === "--json") opts.json = true;
    else if (a === "--write") opts.write = true;
    else if (a === "--repo-root") opts.repoRoot = argv[++i];
    else if (a === "--corpus") opts.corpus = argv[++i];
    else if (a === "--help" || a === "-h") opts.help = true;
    else return { error: `unknown argument ${a}` };
  }
  return { opts };
}

export function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    process.stderr.write(`USAGE: ${parsed.error}\n${USAGE}\n`);
    return EXIT.NOT_EVALUATED;
  }
  const opts = parsed.opts;
  if (opts.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (!opts.mode) {
    process.stderr.write(`USAGE: one of --verify / --manifest / --build is required\n${USAGE}\n`);
    return EXIT.NOT_EVALUATED;
  }
  const repoRoot = path.resolve(opts.repoRoot || path.resolve(HERE, "..", ".."));
  const protocol = loadProtocolRecords();
  const carrierFile = path.resolve(opts.corpus || CORPUS_FILE);
  const carrier = readCorpusFile(carrierFile);

  const emit = (payload, text) => {
    if (opts.json) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    else process.stdout.write(`${text}\n`);
  };

  if (opts.mode === "manifest") {
    if (carrier.state !== "ok") {
      emit({ state: STATE.NOT_EVALUATED, carrier: carrier.state, error: carrier.error }, `NOT-EVALUATED: corpus.jsonl ${carrier.state} (${carrier.error || ""})`);
      return EXIT.NOT_EVALUATED;
    }
    const m = manifest(carrier.records, protocol);
    const text = [
      `progress-path corpus manifest — ${m.carrier} (${m.criterion || "no criterion"})`,
      `events: ${m.events} (production: ${m.production_events})`,
      `splits: ${JSON.stringify(m.splits)}`,
      `lineages: ${m.lineages}`,
      `outcome_classes: ${JSON.stringify(m.outcome_classes)}`,
      `production_outcome_classes: ${JSON.stringify(m.production_outcome_classes)}`,
      `discussed_dev_cases: ${m.discussed_dev_cases}`,
      `source_binding_kinds: ${JSON.stringify(m.source_binding_kinds)}`,
      `sealed_boundary_sha256: ${m.sealed_boundary_sha256}`,
      `self-check: ${m.state}${m.reasons.length ? ` (${m.reasons.map((r) => r.code).join(", ")})` : ""}`,
    ].join("\n");
    emit(m, text);
    return m.state === STATE.PASS ? EXIT.PASS : EXIT.RED;
  }

  const gitState = gitAvailable(repoRoot);
  if (!gitState.ok) {
    emit(
      { state: STATE.NOT_EVALUATED, reason: `git history unavailable: ${gitState.reason}` },
      `NOT-EVALUATED: git history unavailable at ${repoRoot} (${gitState.reason}) — 派生不可执行，⛔ 不当作通过`,
    );
    return EXIT.NOT_EVALUATED;
  }

  let derived;
  try {
    derived = deriveCorpus(repoRoot);
  } catch (e) {
    emit({ state: STATE.RED, reason: `derivation failed: ${e.message}` }, `RED: derivation failed — ${e.message}`);
    return EXIT.RED;
  }

  if (opts.mode === "build") {
    const payload = { state: STATE.PASS, events: derived.length, wrote: false, file: carrierFile, audit: null };
    if (!opts.write) {
      emit(payload, `derived ${derived.length} events (not written; pass --write)`);
      return EXIT.PASS;
    }
    // 先写出，再【重读磁盘】做独立审计：审计的对象是交付物，而不是内存里的派生结果。
    fs.writeFileSync(carrierFile, serialize(derived));
    payload.wrote = true;
    const written = readCorpusFile(carrierFile);
    if (written.state !== "ok") {
      emit({ ...payload, audit: { verdict: "fail", reason: written.error } }, `RED: wrote ${carrierFile} but could not read it back (${written.error})`);
      return EXIT.RED;
    }
    const drift = compareDerived(deriveCorpus(repoRoot), written.records);
    const verdict = drift.length ? "fail" : "pass";
    const auditedAt = new Date().toISOString();
    const audited = written.records.map((r) => ({ ...r, audit: { ...r.audit, verdict, audited_at: auditedAt } }));
    fs.writeFileSync(carrierFile, serialize(audited));
    payload.audit = { verdict, drift };
    emit(
      payload,
      drift.length
        ? `RED: wrote ${carrierFile} but the post-write derivation audit FAILED (${drift.length} drift reason(s): ${drift.map((d) => d.code).join(", ")})`
        : `wrote ${audited.length} events to ${carrierFile}; post-write derivation audit: pass`,
    );
    return drift.length ? EXIT.RED : EXIT.PASS;
  }

  // --verify
  if (carrier.state !== "ok") {
    emit(
      { state: STATE.NOT_EVALUATED, carrier: carrier.state, error: carrier.error },
      `NOT-EVALUATED: corpus.jsonl ${carrier.state} (${carrier.error || ""}) — 没有可比对的交付物`,
    );
    return EXIT.NOT_EVALUATED;
  }
  const drift = compareDerived(derived, carrier.records);
  const selfCheck = validateCorpus(carrier.records, protocol);
  const reasons = [...drift, ...selfCheck.reasons];
  const payload = {
    state: reasons.length ? STATE.RED : STATE.PASS,
    events: carrier.records.length,
    derived_events: derived.length,
    derivation_drift: drift,
    self_check: selfCheck,
    manifest: reasons.length ? null : manifest(carrier.records, protocol),
  };
  const text = [
    `progress-path corpus verify — ${carrier.path}`,
    `events: ${carrier.records.length} (derived ${derived.length})`,
    `derivation: ${drift.length ? "DRIFT" : "matches git"}`,
    `self-check: ${selfCheck.state}`,
    ...reasons.slice(0, 40).map((r) => `  - ${r.code}: ${r.detail}`),
    reasons.length > 40 ? `  … (+${reasons.length - 40} more)` : null,
    reasons.length ? "RESULT RED" : "RESULT PASS",
  ].filter(Boolean).join("\n");
  emit(payload, text);
  return reasons.length ? EXIT.RED : EXIT.PASS;
}

const invokedDirectly = (() => {
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}
