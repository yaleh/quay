// report/analyzer-execution-binding.ts — WHAT PRODUCER a run's shards were really answered by
// (task gap-domain-history-production-execution-binding; GOAL-932 / AC-1103 Plan 3's model axis).
//
// ── THE DEFECT THIS MODULE CLOSES ─────────────────────────────────────────────────────────────
// The analyzer shard cache is keyed on a model/configuration axis. The production generator is a
// per-run FACTORY that carries no caller of its own, so the axis fell back to the literal
// `model:unstated` — EVERY configured producer shared ONE identity. Reproduced independently: with
// one approved artifact/plan held fixed, changing ONLY the profile's model (A→B) still reused all
// three of A's shards (0 new invocations), and changing ONLY the launcher did the same. The carrier
// recorded `model:unstated` in both runs, so the reuse was not even visible as a wrong answer.
//
// ── THE READING ──────────────────────────────────────────────────────────────────────────────
// A producer is identified by the ARGV the configured ROLE really resolves to — the launcher
// executable plus every flag (including `--model`), read through the SAME host resolution the run
// itself uses (`report-model-host.ts --binding-only` ⇒ `launchArgv`). The identity is
// `model:<role>:<sha256(argv)[0..16]>`:
//
//   · it is REPRODUCIBLE — two runs over one unchanged configuration derive the same string;
//   · it is SENSITIVE — any argv change (model alias, launcher, settings path, flags) re-keys;
//   · it is HONEST — a configuration that cannot be resolved is NOT folded into a shared string.
//     It becomes `model:unresolved:<code>` AND the run is marked NON-CACHEABLE, so an unknown
//     producer can never read (or be read as) another producer's answers.
//
// ⛔ Nothing secret is persisted. The digest covers the complete argv, but the binding record keeps
// only the role, the launcher path and the `--model` alias — no token, no settings body, no
// credential. The full argv is evidence (a probe may print it), never a run carrier.
//
// ── WHAT IT IS NOT ───────────────────────────────────────────────────────────────────────────
// ⛔ Not a second launcher, not a scheduler, not a role resolver: it ASKS the existing host what it
// resolved and records the answer. The host is asked in `--binding-only` mode, which resolves the
// argv and EXITS — no model is launched, so a plan/acceptance never spends a call.

import { spawnSync } from "node:child_process";
import { sha256Hex } from "../kernel/sha256.ts";
import { stableStringify } from "../semantic/semantic-fingerprint.ts";

export const ANALYZER_MODEL_BINDING_SCHEMA = "quay-analyzer-model-binding/v1";

/** The closed set of readings. `bound` ⇔ a launcher + its argv were RESOLVED; anything else is a
 *  named non-reading, never an empty identity (硬规则 3b). */
export type AnalyzerModelBindingState = "bound" | "unresolved";

/** WHY a binding could not be evaluated. A closed vocabulary so a reader can tell 「the host is not
 *  installed」 from 「the carrier does not declare this role」 without parsing prose. */
export type AnalyzerModelBindingCode =
  | "binding-not-supplied"
  | "host-unavailable"
  | "host-unreadable"
  | "launcher-unavailable"
  | "argv-unusable"
  | "binding-invalid";

export interface AnalyzerModelBinding {
  schema: typeof ANALYZER_MODEL_BINDING_SCHEMA;
  state: AnalyzerModelBindingState;
  /** The profile ROLE the launcher was resolved through (`report-synthesizer` in production). */
  role: string;
  /** The resolved launcher executable = the argv's own `argv[0]`. `null` ⇔ nothing was resolved. */
  launcher: string | null;
  /** The `--model` ALIAS the resolved argv declares. `null` ⇔ the argv declares none — ⛔ not
   *  「an unknown model」, and never a substituted value. */
  model: string | null;
  /** sha256 over `{schema, role, argv}` — the reproducible address of the WHOLE resolved argv.
   *  `null` ⇔ no argv was resolved. */
  digest: string | null;
  /** The machine reading of a non-`bound` state (`null` ⇔ bound). */
  code: AnalyzerModelBindingCode | null;
  /** Why it is not bound — the host's own words when it had any (a role the carrier does not
   *  declare, a launcher shape with no `-p`, a host that printed nothing). */
  reason: string | null;
}

/** The prefix EVERY unresolved identity carries. The runtime reads it to decide cacheability, so a
 *  producer that could not be resolved can never be mistaken for a resolved one (硬规则 3b). */
export const ANALYZER_MODEL_IDENTITY_UNRESOLVED_PREFIX = "model:unresolved:";

/** THE identity a run's shard cache keys its model axis on. ⛔ Never a shared literal for different
 *  producers: a bound configuration is addressed by its argv digest, an unresolved one by a NAMED
 *  non-cacheable reading. */
export function analyzerModelIdentity(binding: AnalyzerModelBinding | null | undefined): string {
  if (!binding || binding.state !== "bound" || typeof binding.digest !== "string" || binding.digest === "") {
    const code = binding && typeof binding.code === "string" ? binding.code : "binding-not-supplied";
    return `${ANALYZER_MODEL_IDENTITY_UNRESOLVED_PREFIX}${code}`;
  }
  return `model:${binding.role || "role-unstated"}:${binding.digest.slice(0, 16)}`;
}

/** Is this cache-identity string the NAMED unresolved reading (rather than a resolved producer's)? */
export function isUnresolvedModelIdentity(identity: unknown): boolean {
  return typeof identity === "string" && identity.startsWith(ANALYZER_MODEL_IDENTITY_UNRESOLVED_PREFIX);
}

/** May a run under this binding read OR write the analyzer shard cache? An unresolved producer may
 *  not: its identity would be shared by every other unresolved run, so a hit would be 「another
 *  producer's answer」 and a write would poison that shared slot. */
export function bindingIsCacheable(binding: AnalyzerModelBinding | null | undefined): boolean {
  return Boolean(binding && binding.state === "bound" && typeof binding.digest === "string" && binding.digest !== "");
}

/** The PER-CALL flags a resolved launcher argv carries. They are EXECUTION CONTROLS (the run's turn
 *  ceiling, the shard's output cap, …) — ⛔ NOT the producer. Leaving them in the digest would make a
 *  run's cache identity move when a caller changed an unrelated control, and would make the binding
 *  probe (which resolves the argv without a call's parameters) unable to match the argv a real call
 *  spawns. The identity therefore addresses launcher + profile/model + settings + role, and the
 *  per-call parameters stay where they belong: on the run's own synthesis plan. */
export const PER_CALL_LAUNCHER_FLAGS: readonly string[] = [
  "--max-turns",
  "--timeout-ms",
  "--max-output-tokens",
  "--level",
  "--call-id",
  "--kind",
  "--answer-mode",
];

/** The argv with its per-call controls removed — the IDENTITY-RELEVANT argv. */
export function modelBindingArgv(argv: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(argv)) return [];
  const kept: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = String(argv[index]);
    if (PER_CALL_LAUNCHER_FLAGS.includes(token)) {
      const next = argv[index + 1];
      // A flag's value is skipped with it (unless the flag is the last element).
      if (typeof next === "string" && !next.startsWith("--")) index += 1;
      continue;
    }
    kept.push(token);
  }
  return kept;
}

/** The digest of one resolved launcher argv (`null` when there is no argv to address). */
export function modelBindingDigest(role: string, argv: readonly string[] | null | undefined): string | null {
  if (!Array.isArray(argv) || argv.length === 0) return null;
  return sha256Hex(
    stableStringify({
      schema: ANALYZER_MODEL_BINDING_SCHEMA,
      role: typeof role === "string" ? role : "",
      argv: modelBindingArgv(argv),
    }),
  );
}

/** The `--model` value in a resolved argv. `null` ⇔ no such flag — ⛔ never a substituted default
 *  (the argv is the declaration; a profile that declares no model has none). */
export function declaredModelFromArgv(argv: readonly string[] | null | undefined): string | null {
  if (!Array.isArray(argv)) return null;
  const index = argv.indexOf("--model");
  if (index < 0 || index + 1 >= argv.length) return null;
  const value = argv[index + 1];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** ONE resolved argv → ONE binding. A launcher-less argv is `argv-unusable` BY NAME: it names no
 *  producer, and a digest over nothing would be the very 「everyone is equal」 identity being fixed. */
export function modelBindingFromArgv(role: string, argv: readonly string[] | null | undefined): AnalyzerModelBinding {
  const resolvedRole = typeof role === "string" && role.trim() !== "" ? role.trim() : "";
  if (!Array.isArray(argv) || argv.length === 0 || typeof argv[0] !== "string" || argv[0].trim() === "") {
    return unresolvedModelBinding(
      resolvedRole,
      "argv-unusable",
      "the launcher argv resolved to nothing (no executable at argv[0]) — an identity over an empty argv would be shared by every unresolved producer",
    );
  }
  return {
    schema: ANALYZER_MODEL_BINDING_SCHEMA,
    state: "bound",
    role: resolvedRole,
    launcher: argv[0],
    model: declaredModelFromArgv(argv),
    digest: modelBindingDigest(resolvedRole, argv),
    code: null,
    reason: null,
  };
}

export function unresolvedModelBinding(role: string, code: AnalyzerModelBindingCode, reason: string): AnalyzerModelBinding {
  return {
    schema: ANALYZER_MODEL_BINDING_SCHEMA,
    state: "unresolved",
    role: typeof role === "string" ? role : "",
    launcher: null,
    model: null,
    digest: null,
    code,
    reason,
  };
}

/** Is this value shaped like a binding? (A handoff/manifest that carries one is CHECKED before it is
 *  trusted; an arbitrary object is not read as a producer.) */
export function isAnalyzerModelBinding(value: unknown): value is AnalyzerModelBinding {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Partial<AnalyzerModelBinding>;
  if (candidate.schema !== ANALYZER_MODEL_BINDING_SCHEMA) return false;
  if (candidate.state !== "bound" && candidate.state !== "unresolved") return false;
  if (candidate.state === "bound") {
    return typeof candidate.launcher === "string" && candidate.launcher !== "" && typeof candidate.digest === "string" && /^[0-9a-f]{64}$/.test(candidate.digest);
  }
  return typeof candidate.code === "string";
}

/** A one-line reading for an operator/log — ⛔ never used as the identity itself. */
export function describeModelBinding(binding: AnalyzerModelBinding | null | undefined): string {
  if (!binding) return "no producer binding was resolved for this run";
  if (binding.state !== "bound") {
    return `producer NOT bound (${binding.code ?? "unknown"}): ${binding.reason ?? "no reason was reported"}; the shard cache is NOT used`;
  }
  return `launcher ${JSON.stringify(binding.launcher)} model ${binding.model === null ? "(none declared)" : JSON.stringify(binding.model)} via role ${JSON.stringify(binding.role)} — argv digest ${String(binding.digest).slice(0, 16)}…`;
}

/** The drift between an ACCEPTED binding and the one observed later. `null` ⇔ they agree (or there
 *  is nothing to compare, which is NOT agreement — see `bothKnown`). */
export function bindingDriftProblem(
  accepted: AnalyzerModelBinding | null | undefined,
  observed: AnalyzerModelBinding | null | undefined,
): { code: string; subject: string; reason: string } | null {
  if (!accepted || !observed) return null;
  if (accepted.state !== "bound" || observed.state !== "bound") {
    // An accepted BOUND producer that can no longer be resolved at execution time IS drift: the
    // configuration that was accepted is not the one that would run.
    if (accepted.state === "bound" && observed.state !== "bound") {
      return {
        code: "producer-drift",
        subject: "model-binding",
        reason: `the run was accepted under launcher ${JSON.stringify(accepted.launcher)} model ${JSON.stringify(accepted.model)} (role ${JSON.stringify(accepted.role)}), but this execution resolves NO launcher (${observed.code}: ${observed.reason ?? "no reason"}) — the accepted producer is not the one that would run`,
      };
    }
    return null;
  }
  const fields = (["role", "launcher", "model", "digest"] as const).filter((field) => accepted[field] !== observed[field]);
  if (fields.length === 0) return null;
  return {
    code: "producer-drift",
    subject: "model-binding",
    reason: `the run was accepted under ${fields.map((field) => `${field}=${JSON.stringify(accepted[field])}`).join(", ")}; this execution resolves ${fields.map((field) => `${field}=${JSON.stringify(observed[field])}`).join(", ")} — a producer that changed between acceptance and execution may not answer under the accepted identity`,
  };
}

/** The per-ANSWER check: the host reports the launcher it built and the `--model` it asked for. If
 *  those disagree with the binding this run was accepted under, the answer belongs to ANOTHER
 *  producer and must not be stored under the accepted key. A host that reports neither is
 *  「not evaluated」 — ⛔ never read as agreement, and ⛔ never turned into a refusal. */
export function answerProducerProblem(
  binding: AnalyzerModelBinding | null | undefined,
  reported: { launcher?: string | null; declaredModel?: string | null } | null | undefined,
): { code: string; reason: string } | null {
  if (!bindingIsCacheable(binding) || !reported) return null;
  const mismatched: string[] = [];
  if (typeof reported.launcher === "string" && reported.launcher !== "" && reported.launcher !== binding!.launcher) {
    mismatched.push(`launcher=${JSON.stringify(reported.launcher)} ≠ accepted ${JSON.stringify(binding!.launcher)}`);
  }
  if (typeof reported.declaredModel === "string" && reported.declaredModel !== "" && reported.declaredModel !== binding!.model) {
    mismatched.push(`model=${JSON.stringify(reported.declaredModel)} ≠ accepted ${JSON.stringify(binding!.model)}`);
  }
  if (mismatched.length === 0) return null;
  return {
    code: "PRODUCER_DRIFT",
    reason: `the host answered through a producer this run was NOT accepted under (${mismatched.join(", ")}) — its answer may not be stored under the accepted identity`,
  };
}

// ── RESOLVING THE BINDING, THROUGH THE HOST THAT WILL MAKE THE CALL ─────────────────────────
//
// The binding is not re-derived here from a second profile parser (that would be a second resolution
// that could disagree with the launcher's). The HOST is asked, in `--binding-only` mode: it resolves
// `launchArgv(role)` exactly as a real call would, prints the argv it would spawn, and EXITS. Zero
// model calls, one reading.
export interface ModelBindingProbeRunner {
  (hostArgv: readonly string[], args: readonly string[], cwd: string): { status: number | null; stdout: string; stderr: string; error?: { message: string } | null };
}

export interface ProbeModelBindingOptions {
  root: string;
  role: string;
  /** `resolveReportModelHostArgv().argv` — `null` ⇒ the host script could not be located. */
  hostArgv: readonly string[] | null;
  hostUnavailableReason?: string | null;
  /** Test seam: the process runner. Omitted ⇒ a real `spawnSync`. */
  run?: ModelBindingProbeRunner | null;
  /** How long the probe may take. A hung carrier is `host-unreadable`, never a hung prepare. */
  timeoutMs?: number;
}

/** The probe spawns the host (node + strip-types) and waits for ONE small document. Generous on
 *  purpose: a loaded host must not turn 「the probe was slow」 into 「the producer is unknown」 — the
 *  bound exists only so a HUNG carrier cannot hang a prepare. */
const DEFAULT_PROBE_TIMEOUT_MS = 120_000;

function defaultProbeRunner(hostArgv: readonly string[], args: readonly string[], cwd: string) {
  const [exec, ...rest] = hostArgv;
  return spawnSync(String(exec), [...rest.map((part) => String(part)), ...args], {
    cwd,
    encoding: "utf8",
    timeout: DEFAULT_PROBE_TIMEOUT_MS,
    input: "",
    maxBuffer: 4 * 1024 * 1024,
  }) as unknown as { status: number | null; stdout: string; stderr: string; error?: { message: string } | null };
}

/** The host's binding document (the same `quay-report-model-call/v1` envelope, in `binding` mode). */
interface HostBindingDocument {
  schema?: string;
  ok?: boolean;
  answerMode?: string;
  terminal?: string;
  reason?: string | null;
  launcher?: string | null;
  declaredModel?: string | null;
  argv?: string[];
}

function lastJsonDocument(stdout: string): HostBindingDocument | null {
  const lines = String(stdout ?? "").split("\n");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (!line.startsWith("{") || !line.endsWith("}")) continue;
    try {
      const parsed = JSON.parse(line) as HostBindingDocument;
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // keep looking: a launcher/plugin notice may have printed a `{…}` fragment
    }
  }
  return null;
}

/** Resolve the producer this workspace's configured role really launches. NEVER throws: a probe
 *  that cannot be taken is a NAMED unresolved binding, because 「readable failure」 and 「no binding」
 *  are different readings and neither may abort a prepare (硬规则 3b). */
export function probeModelBinding(options: ProbeModelBindingOptions): AnalyzerModelBinding {
  const role = typeof options?.role === "string" && options.role.trim() !== "" ? options.role.trim() : "";
  const hostArgv = Array.isArray(options?.hostArgv) ? options.hostArgv : null;
  if (hostArgv === null || hostArgv.length === 0) {
    return unresolvedModelBinding(
      role,
      "host-unavailable",
      options?.hostUnavailableReason ?? "the report model host script could not be located, so the configured producer cannot be resolved",
    );
  }
  const run = options.run ?? defaultProbeRunner;
  let result: { status: number | null; stdout: string; stderr: string; error?: { message: string } | null };
  try {
    result = run(hostArgv, ["--binding-only", "--root", options.root, "--role", role || "report-synthesizer"], options.root);
  } catch (e) {
    return unresolvedModelBinding(role, "host-unreadable", `the binding probe could not be run (${(e as Error).message})`);
  }
  if (result?.error) {
    return unresolvedModelBinding(role, "host-unreadable", `the binding probe failed: ${result.error.message}`);
  }
  const document = lastJsonDocument(result.stdout);
  if (document === null) {
    const tail = String(result.stderr ?? "").trim().split("\n").filter(Boolean).slice(-2).join(" | ");
    return unresolvedModelBinding(role, "host-unreadable", `the host printed no binding document (exit ${String(result.status)})${tail === "" ? "" : `: ${tail}`}`);
  }
  if (document.answerMode !== "binding") {
    return unresolvedModelBinding(role, "binding-invalid", `the host answered in ${JSON.stringify(document.answerMode ?? "an unstated mode")} mode, not "binding" — its document does not carry a resolved launcher`);
  }
  if (document.terminal !== "ok" || !Array.isArray(document.argv) || document.argv.length === 0) {
    // The host's own NAMED pre-launch reading (`LAUNCHER_UNAVAILABLE` + `ROLE_UNDECLARED: …`).
    return unresolvedModelBinding(
      role,
      "launcher-unavailable",
      document.reason ?? `the host reported terminal ${JSON.stringify(document.terminal ?? null)} for role ${JSON.stringify(role)} without a resolved launcher argv`,
    );
  }
  const binding = modelBindingFromArgv(role, document.argv);
  if (binding.state !== "bound") return binding;
  // ⛔ The host's OWN readings must agree with the argv it printed: a launcher/model pair that does
  // not match the argv it says it would spawn is a self-contradicting document, not a binding.
  if (typeof document.launcher === "string" && document.launcher !== "" && document.launcher !== binding.launcher) {
    return unresolvedModelBinding(
      role,
      "binding-invalid",
      `the host reported launcher ${JSON.stringify(document.launcher)} but printed argv[0]=${JSON.stringify(binding.launcher)} — a self-contradicting binding is not a reading`,
    );
  }
  if (typeof document.declaredModel === "string" && document.declaredModel !== "" && document.declaredModel !== binding.model) {
    return unresolvedModelBinding(
      role,
      "binding-invalid",
      `the host reported model ${JSON.stringify(document.declaredModel)} but printed a --model value of ${JSON.stringify(binding.model)} — a self-contradicting binding is not a reading`,
    );
  }
  return binding;
}

/** The summary a run persists (⛔ the full argv never enters a carrier: the digest addresses it, so
 *  only the three non-secret fields are written). It IS an `AnalyzerModelBinding` plus the readings
 *  a later execution needs to re-check it. */
export interface PersistedModelBinding extends AnalyzerModelBinding {
  /** `analyzerModelIdentity(binding)` — the string the shard cache's model axis carries. */
  identity: string;
  /** `bindingIsCacheable(binding)`: may this run read/write the analyzer shard cache? */
  cacheable: boolean;
}

export function persistedModelBinding(binding: AnalyzerModelBinding | null | undefined): PersistedModelBinding | null {
  if (!binding) return null;
  return {
    schema: ANALYZER_MODEL_BINDING_SCHEMA,
    state: binding.state,
    role: binding.role,
    launcher: binding.launcher,
    model: binding.model,
    digest: binding.digest,
    code: binding.code,
    reason: binding.reason,
    identity: analyzerModelIdentity(binding),
    cacheable: bindingIsCacheable(binding),
  };
}
