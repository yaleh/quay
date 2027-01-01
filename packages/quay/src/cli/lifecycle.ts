// cli/lifecycle.ts — QENG-3 lifecycle command handlers (`complete` /
// `adjudicate` / `promote` / `retreat`).
// Migrated verbatim from packages/quay/bin/quay.ts dispatch body by
// gap-cli-import-command-migration-into-src. No behavior change.

import { resolveGateLogPath } from "../gate/gate-log.ts";
import { runComplete, runAdjudicate, runPromote, runRetreat } from "../gate/lifecycle.ts";
// The CLOSED status vocabulary `--expected-status` validates against — the same source
// `TRANSITIONS`/`legalForward` are derived from, so a new status validates here automatically
// instead of needing a second hand-written list (single source of truth).
import { TASK_STATUSES, type TaskStatus } from "../core/types.ts";
import {
  parseVerbless,
  withProvider,
  pinAcceptanceEnv,
  resolveAcceptanceEnvFile,
  withGuardedErrors,
} from "./shared.ts";
import type { CliFlags } from "./shared.ts";
import type { CliCtx } from "./context.ts";

// QENG-3: complete/adjudicate/promote/retreat lifecycle. Verb-less top-level
// commands (id lands in `sub`), each mirroring the `gate` branch: withProvider
// resolves the client + cfg; logPath via resolveGateLogPath; each run* fn sets
// its own process.exitCode. QUAY_ACCEPTANCE_CWD is pinned before commands that
// may run the acceptance gate (complete, and promote's ready→done delegate).
//
// gap-task-status-events-abi-writes-and-creation: every flip these three verbs perform is stamped
// with its provenance — `actorKind:"cli"` (this IS the CLI surface) plus the caller's optional
// `--correlation-id`. The `actor.kind` term is NOT a flag: a caller must not be able to label its own
// write something it is not, so the surface declares itself. The correlation id IS a flag, because
// only the caller knows that two writes belong to one operation; omitted, the record carries no
// `cause.correlationId` at all rather than an empty one (hard rule 6).
//
// gap-routine-semantic-dedup-scan-lifecycle-handler-wrappers: the four verbs used to repeat the
// SAME skeleton byte-for-byte — parseVerbless → missing-id guard → withProvider →
// resolveGateLogPath → (optional pinAcceptanceEnv) → withGuardedErrors → one delegated run* call.
// Only the delegated `run*` and whether the acceptance env is pinned actually differed, so the
// skeleton lives once in `withLifecycleHandler` below and each verb supplies just its own tail.
// Pinning stays OPT-IN (`pinEnv`), not a property of "being a lifecycle verb": adjudicate and
// retreat never run the acceptance gate, so pinning QUAY_ACCEPTANCE_* for them would be a
// behavior change, not a refactor.

/** The provenance pair every lifecycle verb stamps on its status write. */
function cliProvenance(vf: CliFlags): { actorKind: string; correlationId?: string } {
  const correlationId = typeof vf["correlation-id"] === "string" ? vf["correlation-id"] : undefined;
  return { actorKind: "cli", ...(correlationId !== undefined ? { correlationId } : {}) };
}

/** What a verb's delegated `run*` receives from the shared handler skeleton. */
interface LifecycleRunContext {
  client: any;
  cfg: { workspaceRoot: string };
  id: string;
  vf: CliFlags;
  logPath: string;
}

interface LifecycleHandlerOptions {
  /**
   * Pin QUAY_ACCEPTANCE_CWD/… before delegating. Opt-in: only the verbs that
   * may run the acceptance gate (`complete`, `promote`'s ready→done delegate)
   * set it — see DIR-046-A in `pinAcceptanceEnv`'s own doc comment.
   */
  pinEnv?: boolean;
}

/**
 * Build a verb-less lifecycle CLI handler around the one shared skeleton.
 *
 * `verb` is used ONLY for the missing-id usage error (`quay <verb>: …`), so each
 * command keeps its own message while sharing the parse/guard/connect/close
 * sequence. Errors the delegated `run*` throws are still funnelled through
 * `withGuardedErrors` (M56-gate-cli-error-ux AC1): missing-task and
 * illegal-transition are user errors (message + exit 1), not stack traces.
 */
function withLifecycleHandler(
  verb: string,
  run: (ctx: LifecycleRunContext) => Promise<void>,
  { pinEnv = false }: LifecycleHandlerOptions = {},
): (ctx: CliCtx) => Promise<void> {
  return async function handler({ sub, rest }: CliCtx): Promise<void> {
    const { flags: vf, id } = parseVerbless(sub, rest);
    if (!id) { console.error(`quay ${verb}: missing required <task-id> argument`); process.exitCode = 1; return; }
    await withProvider(async (client, cfg, provider) => {
      const logPath = resolveGateLogPath(cfg.workspaceRoot, { file: vf.file });
      // DIR-046-A: `--cwd`/`--timeout` (or a pre-set env var) win over the
      // workspaceRoot pin — see pinAcceptanceEnv's own doc comment.
      if (pinEnv) {
        pinAcceptanceEnv({ workspaceRoot: cfg.workspaceRoot, cwd: vf.cwd, timeout: vf.timeout, envFile: resolveAcceptanceEnvFile(cfg, provider) });
      }
      await withGuardedErrors(async () => {
        await run({ client, cfg, id, vf, logPath });
      });
    }, { providerId: vf.provider, root: vf.root });
    return;
  };
}

export const handleComplete = withLifecycleHandler(
  "complete",
  async ({ client, cfg, id, vf, logPath }) => {
    // M56-gate-cli-error-ux (AC1): missing-task is a guarded error.
    await runComplete({ client, id, logPath, workspaceRoot: cfg.workspaceRoot, ...cliProvenance(vf) });
  },
  { pinEnv: true },
);

export const handleAdjudicate = withLifecycleHandler("adjudicate", async ({ client, id, logPath }) => {
  // M56-gate-cli-error-ux (AC1): missing-task is a guarded error.
  await runAdjudicate({ client, id, logPath });
});

/**
 * `--expected-status <status>` — WHICH forward edge the caller means to walk (see `PromoteArgs`,
 * gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance). Omitted ⇒ the verb keeps
 * its historical read-then-walk behaviour, so every existing invocation is unchanged.
 *
 * Both spellings are accepted (`--expected-status` is the CLI convention; `--expectedStatus` matches
 * the MCP argument name). Accepting only one would be the same defect this flag fixes in miniature:
 * `parseFlags` is a permissive bag parser, so an unrecognised `--flag` is silently dropped and the
 * caller's intent would vanish without a word.
 *
 * Returns `{}` for "no intent declared", `{ expectStatus }` for a usable value, and `{ error }` for
 * anything else — `--expected-status` with no value (parseFlags stores `true`), a repeated flag (a
 * string[]), or a status outside the closed lifecycle vocabulary. All three are USAGE ERRORS rather
 * than "no intent declared": silently treating a mistyped `--expected-status redy` as absent would
 * reproduce exactly the silent-intent-loss this option exists to close.
 *
 * The error is RETURNED, not thrown: `withGuardedErrors` recognises only the three legacy message
 * shapes (`unknown gate:` / `no such task:` / `illegal transition:`), so a thrown usage error here
 * would surface as a raw stack trace — the CLI's user-error convention is one clean line + exit 1.
 */
function expectStatusFlag(vf: CliFlags): { expectStatus?: string; error?: string } {
  const raw = vf["expected-status"] ?? vf.expectedStatus;
  if (raw === undefined) return {};
  const usage = `quay promote: --expected-status requires one of ${TASK_STATUSES.join("|")}`;
  if (typeof raw !== "string" || raw.trim() === "") return { error: usage };
  const value = raw.trim();
  if (!TASK_STATUSES.includes(value as TaskStatus)) return { error: `${usage} (got ${JSON.stringify(value)})` };
  return { expectStatus: value };
}

export const handlePromote = withLifecycleHandler(
  "promote",
  async ({ client, cfg, id, vf, logPath }) => {
    // M56-gate-cli-error-ux (AC1): missing-task / illegal-transition are
    // guarded errors — assertTransition() throws `illegal transition: ...`.
    const { expectStatus, error } = expectStatusFlag(vf);
    if (error !== undefined) {
      console.error(error);
      process.exitCode = 1;
      return;
    }
    await runPromote({
      client,
      id,
      logPath,
      workspaceRoot: cfg.workspaceRoot,
      ...(expectStatus !== undefined ? { expectStatus } : {}),
      ...cliProvenance(vf),
    });
  },
  { pinEnv: true },
);

export const handleRetreat = withLifecycleHandler("retreat", async ({ client, id, vf, logPath }) => {
  // M56-gate-cli-error-ux (AC1): missing-task / illegal-transition are
  // guarded errors — assertTransition() throws `illegal transition: ...`.
  await runRetreat({ client, id, reason: vf.reason, logPath, ...cliProvenance(vf) });
});
