// sha256.ts — the ONE sha256 helper family (`sha256OfString` / `sha256OfBuffer` / `sha256Hex` /
// `sha256File`), a plugin-scripts leaf. `sha256OfString` and `sha256OfBuffer` are the TWO digest
// implementations; both bodies are `createHash("sha256").update(...).digest("hex")`, differing only
// in whether the input is a UTF-8 string or an already-encoded Buffer. The other two are
// DELEGATIONS that add no digest body of their own: `sha256Hex` is the dispatching form for call
// sites whose input type is a union (`string | Buffer`), `sha256File` is the file form (read the
// bytes, then hash them through `sha256OfBuffer`).
//
// WHY THIS LEAF EXISTS (`.quay/routine-findings.jsonl` finding `B1`, routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1793491958069`, 2026-11-01): SEVEN independently-declared wrappers
// across six files all reduced to the same 1-2 line createHash('sha256') body —
//   · `plugin/scripts/experiment-manifest.ts`   `sha256Hex`                    (string)
//   · `plugin/scripts/proposal-convergence.ts`  `sha256`                       (string)
//   · `plugin/scripts/execution-policy.ts`      `sha256OfString`               (string)
//   · `plugin/scripts/stage-receipt.ts`         `sha256OfBuffer` / `sha256OfString`
//   · `plugin/scripts/run-identity.ts`          `sha256OfBuffer`
//   · `plugin/scripts/primitives-drift-check.ts` `sha256OfBuffer`
// ~30 repo-wide call sites. Every caller is a `plugin/scripts/*.ts` gate/instrument, so the leaf
// lives in this directory rather than `packages/quay/src/kernel/`: no `packages/**` caller needs it,
// and a `packages/**` → `plugin/**` edge would be a reverse edge (import-graph-check ratchet).
//
// ── THE SECOND CONSOLIDATION (2026-12-26) ──────────────────────────────────────────────────────
// `.quay/routine-findings.jsonl` finding
// `sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf` (routine `architecture-analysis`,
// runId `architecture-analysis-1798286092621`): this file declared itself the ONE home and had 7
// importers, yet EIGHT pass-through wrappers were still live OUTSIDE it —
//   · `outer-cron-registry.ts` / `suite-scheduler.ts` / `codex-stage1-live-proof-audit.ts` /
//     `dispatch-gap-profile.ts` / `execution-throughput-profile.ts`  (`sha256Hex`)
//   · `build-evidence-manifest.ts` `sha256String`, `codebuddy-skill-delivery-probe.ts` `sha256Text`,
//     `open-semantic-discovery-routine.ts` `sha256Of` — the SAME one-liner under other names, which
//     is why the by-name census that produced `B1` could not see them
// All eight now import from here (`sha256Hex` exists so the four union-typed call sites keep their
// `string | Buffer` signature without re-declaring a dispatcher each). The claim is enforced by
// `plugin/scripts/sha256-single-home-census.ts` (body-shaped, name-independent, with a planted-sixth
// negative control) — prose alone was what let the eight regrow in the first place.
//
// ── THE THIRD CONSOLIDATION (2026-12-31) ───────────────────────────────────────────────────────
// `.quay/routine-findings.jsonl` finding `sha256file-inline-x3` (concept
// `semantic-dedup-scan|sha256file-inline-x3`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798717507069`): FOUR declarations named `sha256File` existed and only one
// delegated — `stage-receipt.ts` went through `sha256OfBuffer` while
// `build-evidence-manifest.ts`, `codebuddy-probe-lib.ts` and `worker-fan-in.ts` each re-inlined
// `createHash('sha256').update(fs.readFileSync(f)).digest('hex')`.
//   · WHY `sha256File` LIVES HERE AND NOT AT THE CALLERS: "hash a file's bytes" is the SAME digest
//     question the two implementations above answer, differing only in how the bytes are obtained.
//     It delegates to `sha256OfBuffer`, so this leaf still contains exactly TWO digest bodies — the
//     file form adds an input adapter, never a third hash.
//   · THE ERROR POLICY STAYS AT THE CALLER (finding's own `Requested action`). This helper THROWS
//     when the file is unreadable, like `fs.readFileSync` and like its two siblings; a call site
//     that wants "unreadable ⇒ null" keeps a THIN try/catch around it
//     (`codebuddy-probe-lib.ts`'s `string | null` arm). Folding a null arm into the leaf would make
//     two different contracts share one name — the same drift, one level up.
//   · `sha256-single-home-census.ts` still classifies a bare `update(fs.readFileSync(x))` chain as
//     out-of-population (it judges pass-through wrappers only); the four converted sites now import
//     this helper, and the census's report of the remaining file chains is what keeps that visible.
//
// NOT A CHECKER, NOT AN INSTRUMENT: it answers no question of its own and is deliberately absent
// from the capability catalog's QUESTION table — it is a primitive consumed by instruments that do.

import { createHash } from "node:crypto";
import fs from "node:fs";

/** SHA-256 of a UTF-8 string, lowercase hex. */
export function sha256OfString(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

/** SHA-256 of a Buffer, lowercase hex. */
export function sha256OfBuffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * SHA-256 lowercase hex of a UTF-8 string OR an already-encoded Buffer.
 *
 * A DISPATCHER, not a third implementation: it selects one of the two helpers above by the runtime
 * type of `input`, so a call site whose value is a `string | Buffer` union (a profile reading a file
 * as bytes in one arm and hashing a canonical JSON string in another) does not have to keep a
 * private wrapper of its own. The digests are identical to the implementations it selects: Node
 * defaults a string `update` to UTF-8, which `sha256OfString` states explicitly.
 */
export function sha256Hex(input: string | Buffer): string {
  return typeof input === "string" ? sha256OfString(input) : sha256OfBuffer(input);
}

/**
 * SHA-256 lowercase hex of a FILE's bytes — the ONE file form.
 *
 * A DELEGATION, not a third implementation: it obtains the bytes (`fs.readFileSync`) and hands them
 * to `sha256OfBuffer`, so the digest body exists once. THROWS if the file cannot be read — the same
 * contract as `readFileSync` and as the two helpers above; a caller that wants an "unreadable ⇒
 * null" reading wraps this in a try/catch rather than getting a silently-different helper here.
 */
export function sha256File(filePath: string): string {
  return sha256OfBuffer(fs.readFileSync(filePath));
}
