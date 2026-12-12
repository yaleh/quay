// loop-section-config.ts — THE single reader for a `loop.<section>:` block of `.quay/config.yml`.
//
// WHY THIS EXISTS (task gap-routine-semantic-dedup-scan-discovery-config-reader-template, routine
// `semantic-dedup-scan`, finding `discovery-config-reader-template`, runId
// `semantic-dedup-scan-1793943196283`): FOURTEEN `read*Config(workspaceRoot)` functions across TEN
// files carried a BYTE-IDENTICAL 1154-char envelope — open `.quay/config.yml`, parse it, walk
// `loop:`, extract the section, hand it to a per-routine `parse*Section` — each copy differing only
// in (a) the loop key it names and (b) the parse callee it calls. Fourteen copies of a FAIL-CLOSED
// judgement is fourteen places a reader can drift into wearing the same face as "合格" (硬规则 3b),
// so the envelope now lives here ONCE and each routine keeps only what is genuinely its own: its
// section key and its parser.
//
// THE FAMILY (each call site is one line now): arch_discovery · discovery_method ·
// open_semantic_discovery · resource_diagnostic · design_evolution_readings · touches_relax ·
// cross_project_dogfood · architecture_review · arch_coverage_report · arch_cycle_report ·
// adr_enforcement_report · instrument_decay · host_readiness · throughput_ab_refresh.
// (The last two landed AFTER this module did — host_readiness 2026-12-10, throughput_ab_refresh
// 2026-12-12 — carrying fresh hand copies; 硬规则 5b: a same-family new copy is absorbed here, and
// the position test's file enumeration is what makes the next one red.)
//
// ⛔ THE RESIDUAL COPIERS, AND WHY THEY ARE NOT THIS TEMPLATE (硬规则 5b: the count, not a vague
// "elsewhere" — `plugin/test/loop-section-config.test.mjs` pins the exact file sets):
//   · `probe-routine.ts` (`loop.routines`) — a THROWING contract (fail-closed `throw`), not a
//     `{present, config, error}` verdict;
//   · `fan-in-push-lag-check.ts` (`loop.push_lag_threshold_ms`) — a `null | {ms} | {error}` sentinel;
//   · `suite-params.ts` (top-level `suite:`) and `carrier-retention.ts` (top-level `retention:`) —
//     not `loop.<section>` at all;
//   · `packages/quay/src/loop-params.ts` — the KERNEL side, which may not import plugin/scripts.
// A 13th `loop.<section>` tri-state reader copied by hand turns the position test red.
//
// THE CONTRACT THIS MODULE OWNS (and the call sites therefore stop re-deciding):
//   · absent (`present:false`) — no `.quay/config.yml`, or no `loop:` mapping, or no
//     `loop.<section>` key. DEFAULT OFF: the routine is simply not configured. This is a LEGAL
//     answer, not an error.
//   · fail-closed (`present:true` + `error`) — the file could not be READ (any errno other than
//     ENOENT), it is not valid YAML, or `loop:` is not a mapping. ⛔ An unreadable config must not
//     be shaped like "nobody declared the section": "I could not read it" and "it said no" are
//     different facts and stay different values (硬规则 3b).
//   · declared (`present:true`, `error:null`) — `config` is whatever the caller's parser returned
//     (`null` + the parser's own `error` when the section is present but invalid). The parser owns
//     field-level judgement; this module never inspects the section's contents.
//
// ORDER: `readLoopSectionRaw` (I/O) → `readLoopSectionConfig` (the join with one parser). A caller
// that needs the UNPARSED value (three-state loaders, e.g. `touches-relax-config.ts`) calls the raw
// reader; everyone else calls the join.
//
// ⛔ NOT the same thing as `worker-fan-in.ts`'s local `readLoopSection(dir)`, which returns the
// whole `loop:` MAPPING as `Record | null` for the test_command/test_output knobs. That name is
// taken; this module's exports are `readLoopSectionRaw` / `readLoopSectionConfig`.

import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

/** Workspace-relative path of the file every reader here opens. Spelled ONCE. */
export const LOOP_CONFIG_REL = path.join(".quay", "config.yml");

/** What a parser hands back for ONE declared section. `config:null` + `error` = declared but
 *  refused; the pair is never `config` AND `error` both set (the envelope does not re-judge it). */
export interface LoopSectionParseResult<T> {
  config: T | null;
  error: string | null;
}

/** The raw read: `present` = the section exists; `section` = its RAW value; `error` = a fail-closed
 *  reason. `present:false` covers BOTH "no config file at all" and "no `loop.<section>:` key" —
 *  the default-off posture. */
export interface LoopSectionRawRead {
  present: boolean;
  section: unknown | null;
  error: string | null;
}

/** The join a consumer reads: `{present, config, error}` — the shape every `read*Config` in
 *  plugin/scripts returns, so call sites did not change when the envelope moved here. */
export interface LoopSectionRead<T> {
  present: boolean;
  config: T | null;
  error: string | null;
}

/** The fail-closed prefix every read error carries, so a caller printing `error` says what it is. */
const FAIL_CLOSED = "FAIL-CLOSED: .quay/config.yml";

/** A section key is data supplied by the CALL SITE (a literal in the routine), never by a config
 *  file or a CLI flag — an empty one is a programming error, not a workspace condition, so it THROWS
 *  instead of being folded into a present/absent answer. */
function assertSectionKey(sectionKey: unknown): asserts sectionKey is string {
  if (typeof sectionKey !== "string" || sectionKey.trim() === "") {
    throw new Error(`readLoopSection: sectionKey must be a non-empty string (got ${JSON.stringify(sectionKey)})`);
  }
}

/** Read `<workspaceRoot>/.quay/config.yml`'s `loop.<sectionKey>`. Does NO judgement of the
 *  section's CONTENTS — that is the caller's parser, so the two can be tested apart. */
export function readLoopSectionRaw(workspaceRoot: string, sectionKey: string): LoopSectionRawRead {
  assertSectionKey(sectionKey);
  const configPath = path.join(workspaceRoot, LOOP_CONFIG_REL);
  let text: string;
  try {
    text = fs.readFileSync(configPath, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    // ENOENT is the ONLY erratum that means "there is no config file", i.e. the default-off
    // posture. Every other errno (EACCES, EISDIR, EIO …) means the file is THERE and we could not
    // read it — an unreadable config must never be reported as "nobody declared the section".
    if (code === "ENOENT") return { present: false, section: null, error: null };
    return { present: true, section: null, error: `${FAIL_CLOSED} could not be read — ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (e) {
    return { present: true, section: null, error: `${FAIL_CLOSED} is malformed YAML — ${(e as Error).message}` };
  }
  const loop = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).loop : undefined;
  if (loop === undefined || loop === null) return { present: false, section: null, error: null };
  if (typeof loop !== "object" || Array.isArray(loop)) {
    return { present: true, section: null, error: `${FAIL_CLOSED} 'loop:' must be a mapping` };
  }
  const raw = (loop as Record<string, unknown>)[sectionKey];
  if (raw === undefined || raw === null) return { present: false, section: null, error: null };
  return { present: true, section: raw, error: null };
}

/** The join: raw read, then ONE parser call when — and only when — the section is declared. A
 *  read error short-circuits: the parser is never handed `null` as though that were the section
 *  (⛔ "we could not read it" must not be parsed into "it said nothing"). */
export function readLoopSectionConfig<T>(
  workspaceRoot: string,
  sectionKey: string,
  parse: (raw: unknown) => LoopSectionParseResult<T>,
): LoopSectionRead<T> {
  const read = readLoopSectionRaw(workspaceRoot, sectionKey);
  if (read.error !== null) return { present: true, config: null, error: read.error };
  if (!read.present) return { present: false, config: null, error: null };
  const { config, error } = parse(read.section);
  return { present: true, config, error };
}
