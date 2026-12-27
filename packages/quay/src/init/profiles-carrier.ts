// packages/quay/src/init/profiles-carrier.ts — the `.quay/profiles.yml` carrier seam: the shipped
// template, the comment-preserving role-set upgrade, and the disk-touching carrier entry
//
// Extracted VERBATIM from packages/quay/src/init.ts (2026-12-20,
// gap-routine-architecture-analysis-init-ts-profiles-carrier-seam-3543-lines) as one PHASE of that
// god-module's split (precedent: init/carrier-env.ts). The GOAL-923 S5 upgrade landed as a
// self-contained YAML-carrier concern inside the centre (+412/-7 in one commit) while `init/` already
// held three extracted seams; this module is its home. `init.ts` re-exports every public symbol
// declared here, so every existing `from "./init.ts"` import keeps resolving and NOT ONE consumer
// changes.
//
// What is here, and why these ten are ONE concern: the shipped template + the project-name prefix
// (`profilesNamePrefix`, `generateProfilesContent`), the comment-preserving text surgery that adds a
// newer quay's role set to an older carrier (`isPlainMapping`, `profilesUpgradeRefused`,
// `deriveProfilesProjectName`, `insertAtEndOfTopLevelMapping`, `renderIndentedMapping`,
// `upgradeProfilesContent`), and the disk entry (`upgradeProfilesCarrier` + `ProfilesUpgradeReading`).
// They share one decision — "which bytes does the carrier get" — and nothing else in init.ts reads
// their internals.
//
// ⛔ Dependency direction is ONE-WAY: `init.ts` imports this module and never the reverse. A phase
// module must never import `../init.ts` — that would close the `.` ↔ `init` directory cycle that
// `packages/quay/test/directory-cycle.test.mjs` fails on. The atomic write therefore lives in the
// sibling leaf `./atomic-write.ts`, not in the centre.
//
// ⛔ The four internal helpers (`isPlainMapping`, `profilesUpgradeRefused`,
// `insertAtEndOfTopLevelMapping`, `renderIndentedMapping`) stay PRIVATE here exactly as they were
// private in the centre: moving a symbol is not a licence to widen the package surface.

import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { escapeRegExp } from "../kernel/regex-escape.ts";
// The ONE "plain record" narrowing (kernel leaf, finding `asrecord-pair`, routine `semantic-dedup-scan`).
// `isPlainMapping` is the local reading name; the BODY exists once, in the leaf.
import { isPlainRecord as isPlainMapping } from "../kernel/plain-record.ts";
import { BATCH_JOB_PROFILE, REQUESTED_PROFILE_ROLES } from "../core/profile-roles.ts";
import { writeFileAtomic } from "./atomic-write.ts";

/** Build the `<project>-<role>` session-name prefix. Since GOAL-029 `quay-init.sh` is a pure shim
 * that execs this engine, so there is no second implementation to mirror; the produced carrier's
 * byte-equality with the source template is pinned by
 * `plugin/test/profiles-role-coverage-check.test.mjs` (which spawns THIS module, not the vendored
 * bundle, so the pin cannot be satisfied by a stale build artifact). */
export function profilesNamePrefix(projectName: string): string {
  const cleaned = projectName.replace(/[^A-Za-z0-9._-]/g, "-");
  return cleaned === "" ? "quay" : cleaned;
}

/**
 * The SHIPPED `.quay/profiles.yml` template — the ONE authored copy of the profile carrier.
 * Byte-identical to the checked-in `plugin/.quay/profiles.yml` (the file `quay-init.sh` copies
 * into a target workspace and `quay-launch.sh` falls back to), with the role session names
 * parameterised on the project.
 *
 * ⛔ Why the template is duplicated here instead of read from disk (packaging, not preference):
 * this function must work from `src/init.ts` AND from the bundled `dist/quay.js` in every layout
 * the package ships in — repo source tree, the `quay` npm package, the plugin's vendored mirror
 * (`plugin/vendor/quay/dist/`). The shipped file's path relative to this module differs across
 * all three, so no single path is correct in all of them. The duplication is therefore bound by
 * an EXECUTABLE invariant rather than by discipline: `packages/quay/test/init.test.mjs` asserts
 * `generateProfilesContent("quay") === readFileSync(plugin/.quay/profiles.yml)` byte-for-byte, so
 * a one-sided edit cannot land (hard rule 9 — give the rule a product, not a reminder).
 *
 * ⛔ Role session names are `<project>-<role>`, NOT a hardcoded `quay-` prefix. A third-party
 * project that copied quay's literal names collided with quay's OWN sessions, and cross-session
 * delivery addresses peers BY NAME ⇒ misrouting (`sendmessage-shared-worker-name-misroutes`).
 */
export function generateProfilesContent(projectName: string = "quay"): string {
  return SHIPPED_PROFILES_TEMPLATE.replace(/^(\s*name:\s*)quay-/gm, `$1${profilesNamePrefix(projectName)}-`);
}

const SHIPPED_PROFILES_TEMPLATE = [
  "# plugin/.quay/profiles.yml — shipped fallback profile carrier (AC154 profile 抽层）。",
  "# 裸机 / 未迁移目标没有 dev-tree 根 .quay/profiles.yml 时，quay-launch.sh 回退到本文件（同 settings 的",
  "# plugin/.claude/launch.settings.json 回退手法，见 gap-manager-layer-no-verified-install-vector）。",
  "# 通用默认：launcher=claude、model=null——消费者按自己的栈编辑（dev-tree 用 claude-fjdac +",
  "# deepseek-v4-pro-anthropic，见根 .quay/profiles.yml；两份 profiles 结构一致，只差 launcher/model 取值）。",
  "version: 1",
  "",
  "# flag-only 启动参数（对全部 role 生效；与 dev-tree 根 profiles.yml 一致）。",
  "excludeDynamicSystemPromptSections: true",
  "promptSuggestions: false",
  "",
  "profiles:",
  "  worker-default:",
  "    launcher: claude",
  "    model: null",
  "    bare: false",
  "    auth: key              # 原生 claude 读 ANTHROPIC_API_KEY",
  "  manager-local:",
  "    launcher: claude",
  "    model: null",
  "    bare: false",
  "    auth: key",
  "    # 无 unset：出厂 settings（plugin/.claude/launch.settings.json）的 env 本就没有 917k 三件套",
  "    # （裸机通用模板），manager 直接继承文件逐字。dev-tree 根的 manager-local 才需要 unset 917k",
  "    # （dev settings env 含 917k）。",
  "  # GOAL-923 S1：batch job profile —— 一次 job 一次 `claude -p`，不是任务执行会话（任务执行 profile",
  "  # 是 worker-default；fix-worker/selector 等也共享它）。Phase 1 逐字镜像 worker-default 的",
  "  # launcher/model/auth ⇒ 把 job 切到它只改 provenance，行为不变。Phase 1 的边界：⛔ 不合并",
  "  # semantic-extractor / report-synthesizer、⛔ 不引入 raw LLM（无 HTTP completion provider）、",
  "  # ⛔ 不新增 driver kind；两平面的 job/role/载体/控制面/晋升规则见",
  "  # docs/references/semantic-report-planes.md。批量车道要独立模型时改这里（role 名见",
  "  # packages/quay/src/core/profile-roles.ts）。",
  "  llm-default:",
  "    launcher: claude",
  "    model: null",
  "    bare: false",
  "    auth: key",
  "",
  "roles:",
  "  manager:",
  "    profile: manager-local",
  "    name: quay-manager",
  "  outer:",
  "    profile: worker-default",
  "    name: quay-outer",
  "  # 三个 worker role + pool-judge/meta-driver 与 dev-tree 根 profiles.yml 同构：共享 worker-default，",
  "  # 只声明 name 差异（launcher/model 从 profile 继承）。role 键集一致是 DoD——worker-driver 派发",
  "  # `launchArgv(\"task-worker\", …)` 经 profile-policy.ts resolveRole，缺失 role 抛 `role not found`",
  "  # （fail-closed，无回退）⇒ 第三方项目永不派发（gap-shipped-profiles-missing-worker-roles）。",
  "  # ⚠️ mcpBlacklist 同样必须在【两份 carrier】上都落地（gap-worker-mcp-blacklist-strict-config）：",
  "  #   本文件是 quay-init 逐字铺进消费者 .quay/ 的那一份；只改 dev-tree 根 ⇒ 第三方项目功能静默失效",
  "  #   ——这正是 profiles-role-coverage-check.ts 存在的那个「修了一份、init 铺的是另一份」缺陷形状。",
  "  task-worker:",
  "    profile: worker-default",
  "    name: quay-task-worker",
  "    env:",
  "      CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: \"0\"    # 驱动的外部超时是唯一兜底（无此键 claude -p 有 600s end_turn 后台任务宽限）",
  "    # 角色层（⛔ 非 profile 层）：outer 与它们共享 worker-default，挂 profile 会连坐 outer。",
  "    # 三个 role 各写一份（⛔ 不用 YAML 锚点——本文件被 quay-launch.sh 的 python3+yaml 与 TS 的",
  "    # profile-policy.ts 两条路径读，保持与两份 carrier 既有写法一致的朴素形状）。",
  "    mcpBlacklist:",
  "      - chrome-devtools",
  "      - playwright",
  "      - plantuml",
  "  selector:",
  "    profile: worker-default",
  "    name: quay-selector",
  "    effort: low           # 窄判定 role 降档（role 层，不动共享 worker-default 的高 effort）",
  "    mcpBlacklist:",
  "      - chrome-devtools",
  "      - playwright",
  "      - meta-cc",
  "      - archguard",
  "      - plantuml",
  "  fix-worker:",
  "    profile: worker-default",
  "    name: quay-fix-worker",
  "    env:",
  "      CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: \"0\"    # 同 task-worker",
  "    mcpBlacklist:",
  "      - chrome-devtools",
  "      - playwright",
  "      - meta-cc",
  "      - archguard",
  "      - plantuml",
  "  pool-judge:",
  "    profile: worker-default",
  "    name: quay-pool-judge",
  "    effort: low",
  "  meta-driver:",
  "    profile: worker-default",
  "    name: quay-meta-driver",
  "    effort: low",
  "  # GOAL-923 S1：两个 batch job role。只声明 profile/name（⛔ 不新增 env/权限）——Phase 1 是身份分离，",
  "  # 不是能力扩张。名字的单一来源是 packages/quay/src/core/profile-roles.ts；coverage checker 读同一",
  "  # 常量，因此删掉这里任一 role 会让它 RED（profiles-role-coverage-check.test.mjs 两臂都测）。",
  "  # 两平面的 job/role/载体/控制面/晋升规则 → docs/references/semantic-report-planes.md。",
  "  semantic-extractor:",
  "    profile: llm-default",
  "    name: quay-semantic-extractor",
  "  report-synthesizer:",
  "    profile: llm-default",
  "    name: quay-report-synthesizer",
  "",
].join("\n");

// ── The COMMENT-PRESERVING carrier upgrade (GOAL-923 S5) ─────────────────────────────────────────
//
// WHY THIS EXISTS: `quay init` lays `.quay/profiles.yml` down CREATE-IF-ABSENT (see the write section
// — an existing carrier is the user's own file and is never rewritten). That is right for the user's
// choices and fatal for a ROLE SET that grows: a workspace initialized before GOAL-923 never gains
// `semantic-extractor` / `report-synthesizer`, `launchArgv("<new role>")` throws, and the drivers
// that dispatch batch jobs can never start there. The two failures to avoid are symmetric:
//   · overwrite the carrier with the template → the user's launcher/model/env (their whole stack
//     wiring) is silently replaced by bare-machine defaults; and
//   · leave it alone → the workspace silently predates the role set and only fails at dispatch.
// So the upgrade ADDS what is absent and touches nothing else. It is TEXT SURGERY against the parsed
// document, not a YAML round-trip: `YAML.parse` + `YAML.stringify` would delete every comment in the
// file, which is exactly the user-facing knowledge (the stack rationale, the gateway/model pins) this
// repository deliberately keeps in these carriers.
//
// ⛔ Comment-preserving is a PRODUCT, not a promise: `plugin/test/profiles-upgrade-roles.test.mjs`
// asserts the user's comment lines survive byte-for-byte and that a second run is a no-op.
//
// ⛔ Unknown/foreign carriers FAIL CLOSED with a named reason instead of guessing. A carrier with no
// `profiles:` / `roles:` mapping (or no `worker-default` to inherit launcher/model from) is not a
// shape this upgrade can extend; it is left BYTE-IDENTICAL and the caller reports why. The runtime
// half of the same contract is `profile-policy.ts#resolveRole`: a missing role throws and NAMES the
// upgrade command, so a workspace that was never upgraded fails closed at dispatch, not silently.

/** What `upgradeProfilesContent` decided to do. Four states, never a boolean (硬规则 3). */
export type ProfilesUpgradeState = "upgraded" | "unchanged" | "refused";

export interface ProfilesUpgradeResult {
  state: ProfilesUpgradeState;
  /** The full carrier text. Byte-identical to the input unless `state === "upgraded"`. */
  content: string;
  /** Profiles this upgrade ADDED (empty unless `state === "upgraded"`). */
  addedProfiles: string[];
  /** Roles this upgrade ADDED (empty unless `state === "upgraded"`). */
  addedRoles: string[];
  /** Why nothing could be added — present iff `state === "refused"`. */
  reason: string | null;
  /**
   * The prefix ACTUALLY used for the added session names, or `null` when nothing was added (so
   * "no name was needed" is never reported as some name, 硬规则 3b). ⛔ Not the caller's fallback:
   * an existing carrier's own role names win over the workspace directory name, and a reading that
   * echoed the fallback would misstate which rule produced the names on disk.
   */
  projectName: string | null;
}

function profilesUpgradeRefused(raw: string, reason: string): ProfilesUpgradeResult {
  return { state: "refused", content: raw, addedProfiles: [], addedRoles: [], reason, projectName: null };
}

/**
 * The project-name prefix carried by an EXISTING carrier's role session names (`<project>-manager`,
 * `<project>-task-worker`, `<project>-outer`). Derived from the carrier itself so an upgrade keeps
 * naming new sessions exactly like the sessions the project already has — ⛔ never quay's own
 * `quay-` names (those collide with quay's sessions, and cross-session delivery addresses peers BY
 * NAME) and never a name invented from the directory when the file already says what the project is.
 */
export function deriveProfilesProjectName(roles: Record<string, unknown>): string | null {
  const candidates: ReadonlyArray<readonly [string, string]> = [
    ["manager", "-manager"],
    ["task-worker", "-task-worker"],
    ["outer", "-outer"],
  ];
  for (const [roleKey, suffix] of candidates) {
    const role = roles[roleKey];
    if (isPlainMapping(role) && typeof role.name === "string" && role.name.endsWith(suffix)) {
      const prefix = role.name.slice(0, -suffix.length);
      if (prefix.length > 0) return prefix;
    }
  }
  return null;
}

/**
 * Insert `block` (a YAML mapping body, already indented by two spaces) at the END of the top-level
 * mapping named `key`, preserving every existing byte.
 *
 * The block's end is found STRUCTURALLY, not by matching the next key's name: any non-blank line
 * whose first character is not whitespace ends the mapping — INCLUDING a column-0 `#` comment,
 * which is the usual introducer of the NEXT top-level key (inserting before it keeps that comment
 * attached to what it documents). Indented comment/blank lines are part of this mapping's tail.
 * Returns `null` when the mapping is absent or is written inline (`key: {…}`), which the caller
 * reports as a refusal rather than rewriting the user's line.
 */
function insertAtEndOfTopLevelMapping(text: string, key: string, block: string): string | null {
  const lines = text.split("\n");
  const body = block.replace(/\n$/, "").split("\n");
  const header = new RegExp(`^${escapeRegExp(key)}:\\s*(#.*)?$`);
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (header.test(lines[i])) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    // `key: {}` — an explicitly-empty mapping. Rewrite THAT line (and only that line) to the block
    // form, so the upgrade still adds the entries; anything else inline is refused by the caller.
    const emptyInline = new RegExp(`^${escapeRegExp(key)}:\\s*\\{\\s*\\}\\s*(#.*)?$`);
    const inlineIdx = lines.findIndex((l) => emptyInline.test(l));
    if (inlineIdx === -1) return null;
    lines[inlineIdx] = `${key}:`;
    lines.splice(inlineIdx + 1, 0, ...body);
    return lines.join("\n");
  }
  let lastContent = -1;
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 0 && !/^\s/.test(line)) break; // a top-level line ends the mapping
    if (line.trim().length > 0) lastContent = i;
  }
  const insertAt = lastContent === -1 ? headerIdx + 1 : lastContent + 1;
  lines.splice(insertAt, 0, ...body);
  return lines.join("\n");
}

/** Render a nested mapping as YAML indented under a top-level key (two-space unit). */
function renderIndentedMapping(entries: Record<string, unknown>): string {
  const yaml = YAML.stringify(entries, { indent: 2 });
  return yaml
    .split("\n")
    .filter((l) => l.length > 0)
    .map((l) => `  ${l}`)
    .join("\n");
}

/**
 * Add the batch-job profile + roles a carrier from an OLDER quay is missing, preserving every
 * existing byte (comments included). Idempotent: a carrier that already declares them is returned
 * as `unchanged` with the ORIGINAL text, so a second run rewrites nothing.
 *
 * Precedence for the new session names: `projectName` (an explicit `--project`) > the carrier's own
 * role names (`deriveProfilesProjectName`) > `fallbackProjectName` (the workspace directory name,
 * the same default a fresh `quay init` uses).
 */
export function upgradeProfilesContent(
  raw: string,
  opts: { projectName?: string; fallbackProjectName?: string } = {},
): ProfilesUpgradeResult {
  let doc: unknown;
  try {
    doc = YAML.parse(raw);
  } catch (e) {
    return profilesUpgradeRefused(raw, `profiles carrier is not valid YAML: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!isPlainMapping(doc)) return profilesUpgradeRefused(raw, "profiles carrier must be a YAML mapping");
  const profiles = doc.profiles;
  const roles = doc.roles;
  if (!isPlainMapping(profiles)) {
    return profilesUpgradeRefused(raw, "profiles carrier has no top-level `profiles:` mapping to extend");
  }
  if (!isPlainMapping(roles)) {
    return profilesUpgradeRefused(raw, "profiles carrier has no top-level `roles:` mapping to extend");
  }

  const has = (m: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(m, k);
  // A role KEY that exists but is empty (`semantic-extractor:` with no body parses as null) is NOT a
  // usable declaration: `resolveRole` refuses it (`if (!role) throw`), so treating it as "present"
  // would let this upgrade report `unchanged` while dispatch keeps failing — a success-shaped answer
  // to a broken carrier (硬规则 3b). Refuse it BY NAME instead.
  const malformedRoles = REQUESTED_PROFILE_ROLES.filter((r) => has(roles, r) && !isPlainMapping(roles[r]));
  if (malformedRoles.length > 0) {
    return profilesUpgradeRefused(
      raw,
      `role declaration(s) ${malformedRoles.join(", ")} exist but are not mappings — fix them by hand (an empty role is not a dispatchable declaration)`,
    );
  }
  const missingRoles = REQUESTED_PROFILE_ROLES.filter((r) => !has(roles, r));
  if (missingRoles.length === 0) {
    return { state: "unchanged", content: raw, addedProfiles: [], addedRoles: [], reason: null, projectName: null };
  }

  // The profile a new role points at. Phase 1 is an IDENTITY clone: `llm-default` inherits the
  // workspace's own `worker-default` (launcher/model/auth/env), so moving a batch call onto these
  // roles changes provenance only. ⛔ Never a bare-machine default: that would silently move the
  // workspace's model back to `claude` and is exactly the "upgrade changed my stack" failure.
  const addedProfiles: string[] = [];
  const newProfiles: Record<string, unknown> = {};
  if (has(profiles, BATCH_JOB_PROFILE) && !isPlainMapping(profiles[BATCH_JOB_PROFILE])) {
    return profilesUpgradeRefused(
      raw,
      `profile "${BATCH_JOB_PROFILE}" exists but is not a mapping — the roles cannot resolve to it; fix it by hand`,
    );
  }
  if (!has(profiles, BATCH_JOB_PROFILE)) {
    const base = profiles["worker-default"];
    if (!isPlainMapping(base)) {
      return profilesUpgradeRefused(
        raw,
        `cannot add profile "${BATCH_JOB_PROFILE}": the carrier declares no \`worker-default\` profile to inherit launcher/model from`,
      );
    }
    newProfiles[BATCH_JOB_PROFILE] = { ...base };
    addedProfiles.push(BATCH_JOB_PROFILE);
  }

  const project =
    (opts.projectName !== undefined && opts.projectName.trim() !== "" ? opts.projectName.trim() : null) ??
    deriveProfilesProjectName(roles) ??
    (opts.fallbackProjectName !== undefined && opts.fallbackProjectName.trim() !== ""
      ? opts.fallbackProjectName.trim()
      : null);
  if (project === null) {
    return profilesUpgradeRefused(
      raw,
      "cannot derive the project name for the new role session names (no manager/task-worker/outer role name to read it from, and no --project supplied)",
    );
  }
  const prefix = profilesNamePrefix(project);

  const newRoles: Record<string, unknown> = {};
  for (const role of missingRoles) {
    newRoles[role] = { profile: BATCH_JOB_PROFILE, name: `${prefix}-${role}` };
  }

  let content = raw;
  if (addedProfiles.length > 0) {
    const next = insertAtEndOfTopLevelMapping(content, "profiles", renderIndentedMapping(newProfiles));
    if (next === null) {
      return profilesUpgradeRefused(raw, "`profiles:` is written in a form this upgrade cannot extend (expected a block mapping)");
    }
    content = next;
  }
  const withRoles = insertAtEndOfTopLevelMapping(content, "roles", renderIndentedMapping(newRoles));
  if (withRoles === null) {
    return profilesUpgradeRefused(raw, "`roles:` is written in a form this upgrade cannot extend (expected a block mapping)");
  }
  content = withRoles;

  // ⛔ Judge the RESULT before handing it back: text surgery that produces a carrier the parser reads
  // differently than intended must fail closed here, not at the next dispatch. Re-parse and require
  // the added set to be present and every pre-existing role/profile key to still be there.
  let check: unknown;
  try {
    check = YAML.parse(content);
  } catch (e) {
    return profilesUpgradeRefused(raw, `the upgraded carrier did not parse (nothing was changed): ${e instanceof Error ? e.message : String(e)}`);
  }
  const checkRoles = isPlainMapping(check) && isPlainMapping((check as Record<string, unknown>).roles)
    ? ((check as Record<string, unknown>).roles as Record<string, unknown>)
    : null;
  const checkProfiles = isPlainMapping(check) && isPlainMapping((check as Record<string, unknown>).profiles)
    ? ((check as Record<string, unknown>).profiles as Record<string, unknown>)
    : null;
  const lost =
    checkRoles === null
      ? ["roles"]
      : [
          ...Object.keys(roles).filter((k) => !has(checkRoles, k)),
          ...missingRoles.filter((r) => !has(checkRoles, r)),
        ];
  const lostProfiles =
    checkProfiles === null
      ? ["profiles"]
      : [
          ...Object.keys(profiles).filter((k) => !has(checkProfiles, k)),
          ...addedProfiles.filter((p) => !has(checkProfiles, p)),
        ];
  if (lost.length > 0 || lostProfiles.length > 0) {
    return profilesUpgradeRefused(
      raw,
      `the upgraded carrier did not read back as expected (missing ${[...lost, ...lostProfiles].join(", ")}); the original was kept`,
    );
  }

  return { state: "upgraded", content, addedProfiles, addedRoles: [...missingRoles], reason: null, projectName: project };
}

/** The same upgrade against a REAL workspace file — the only place that reads/writes disk. */
export interface ProfilesUpgradeReading extends Omit<ProfilesUpgradeResult, "state"> {
  /** "created" = there was no carrier and the full template was laid down; the three states above
   *  otherwise. Every value is a distinct fact (硬规则 3), never a boolean. */
  state: ProfilesUpgradeState | "created";
  path: string;
  /** True when a NON-dry run changed the file (created or upgraded). */
  wrote: boolean;
}

export function upgradeProfilesCarrier(
  root: string,
  opts: { projectName?: string; dryRun?: boolean } = {},
): ProfilesUpgradeReading {
  const carrierPath = path.join(root, ".quay", "profiles.yml");
  const projectName = opts.projectName ?? path.basename(root);
  if (!fs.existsSync(carrierPath)) {
    const content = generateProfilesContent(projectName);
    const wrote = opts.dryRun !== true;
    if (wrote) {
      fs.mkdirSync(path.dirname(carrierPath), { recursive: true });
      writeFileAtomic(carrierPath, content);
    }
    const parsed: unknown = YAML.parse(content);
    const createdRoles = isPlainMapping(parsed) && isPlainMapping((parsed as Record<string, unknown>).roles)
      ? Object.keys((parsed as Record<string, unknown>).roles as Record<string, unknown>)
      : [];
    const createdProfiles = isPlainMapping(parsed) && isPlainMapping((parsed as Record<string, unknown>).profiles)
      ? Object.keys((parsed as Record<string, unknown>).profiles as Record<string, unknown>)
      : [];
    return {
      state: "created",
      path: carrierPath,
      projectName,
      content,
      addedProfiles: createdProfiles,
      addedRoles: createdRoles,
      reason: null,
      wrote,
    };
  }
  const raw = fs.readFileSync(carrierPath, "utf8");
  const result = upgradeProfilesContent(raw, {
    ...(opts.projectName !== undefined ? { projectName: opts.projectName } : {}),
    fallbackProjectName: projectName,
  });
  const wouldWrite = result.state === "upgraded";
  const wrote = wouldWrite && opts.dryRun !== true;
  if (wrote) writeFileAtomic(carrierPath, result.content);
  return {
    ...result,
    state: result.state,
    path: carrierPath,
    wrote,
  };
}
