#!/usr/bin/env node
// host-share.ts — the HOST-LEVEL share declaration: how much of THIS host one workspace's test
// suite may use. The SINGLE definition point for "what a suite's derived lane count is divided by".
//
// Task: gap-suite-default-oversubscription-assumes-dedicated-host (人 2026-12-12 裁定 = 候选 1).
//
// WHY THIS EXISTS: the suite's derived lane count used to mean "this host is mine" —
// max(1, floor((nproc − in_use) × oversub / S)). The per-repo suite lock gives NO host-level
// reservation, so on a shared host every workspace without a `suite:` section derived ~nproc lanes
// at the same time (measured 2026-11-06: 25 anchors over 21 project roots / 8 users, suites at
// `--test-concurrency=` values from 92 up to the full core count, loadavg 158, 88 cgroup OOM kills
// in one window). The
// defect is the DEFAULT's semantics ("the whole host"), not one project's config — so the fix has
// to live where the default is computed and has to be shared by every workspace, old or new.
//
// THE DECLARATION (YAML mapping, CLOSED schema — unknown keys make the whole file untrusted):
//
//   sharers: <integer >= 1>               how many workspaces are expected to run suites CONCURRENTLY
//                                         on this host; the derived lanes are divided by it.
//   max_test_concurrency: <integer >= 1>   OPTIONAL explicit per-suite ceiling for the MAIN phase.
//                                         When present it is AUTHORITATIVE and nproc-independent
//                                         (it is an operator's statement about this host, so it must
//                                         not silently move when the host's core count is re-read).
//
// RESOLUTION (first EXISTING file wins — every workspace on the host resolves the SAME file):
//   $QUAY_HOST_SHARE_FILE                    (deterministic test seam; when set it is the ONLY candidate)
//   /etc/quay/host-share.yml                 (host-wide, shared by every user)
//   $XDG_CONFIG_HOME/quay/host-share.yml     (per-user, when no host-wide file)
//   ~/.config/quay/host-share.yml            (the XDG default)
//
// FAIL-CLOSED DIRECTION = CONSERVATIVE SHARE, never "the whole host". A MISSING / unreadable /
// malformed / unknown-key declaration does NOT silently degrade to the old nproc-shaped default: it
// falls back to CONSERVATIVE_SHARERS sharers, which can only REDUCE the derived lane count (硬规则 3b:
// "could not read the declaration" is reported as its own state — `declared:false` +
// `fallback_reason` — and never returns the same shape as "read it and it said X").
//
// ⛔ No machine-spec literal lives in this file: every number below is either a POLICY constant
// (CONSERVATIVE_SHARERS — a sharer count, not a host's core count) or read from the host.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";
import { isDirectEntry } from "./gate-script-base.ts";

/** The deterministic test seam: when set (non-empty), it is the ONLY candidate path — so a test can
 *  point at a temp declaration, and can point at a NON-EXISTENT path to exercise the conservative
 *  fallback without depending on the real host. */
export const HOST_SHARE_ENV_SEAM = "QUAY_HOST_SHARE_FILE";

/** The conservative (fail-closed direction) sharer count used when no declaration can be trusted.
 *  It is a POLICY floor for "assume this host is shared", NOT a machine spec: it never describes the
 *  host's capacity, and a declaration always overrides it. A larger number = more conservative
 *  (fewer lanes per workspace). */
export const CONSERVATIVE_SHARERS = 8;

/** The host-wide declaration path — one file for every user on the machine. */
const SYSTEM_DECLARATION_PATH = "/etc/quay/host-share.yml";

/** The declaration's closed key set. An unknown key means the file was written for a schema this
 *  kernel does not understand ⇒ the file is not trusted (conservative fallback, never a guess). */
const DECLARATION_KEYS = ["sharers", "max_test_concurrency"] as const;

export interface HostShare {
  /** How many workspaces are expected to run suites concurrently on this host (>= 1). */
  sharers: number;
  /** The optional explicit per-suite MAIN-phase lane ceiling (authoritative, nproc-independent). */
  maxTestConcurrency?: number;
  /** The file the values were read from; null ⇒ the conservative fallback was used. */
  source: string | null;
  /** True iff a declaration file was read AND validated. False ⇒ conservative fallback. */
  declared: boolean;
  /** Why the conservative fallback was used (never silent — 硬规则 3b). Absent when declared. */
  fallbackReason?: string;
}

/** The candidate declaration paths, in resolution order. The env seam, when set, is EXCLUSIVE. */
export function hostShareCandidates(): string[] {
  const seam = process.env[HOST_SHARE_ENV_SEAM];
  if (seam !== undefined && seam !== "") return [path.resolve(seam)];
  const home = os.homedir();
  const xdg = process.env.XDG_CONFIG_HOME && process.env.XDG_CONFIG_HOME !== ""
    ? process.env.XDG_CONFIG_HOME
    : path.join(home, ".config");
  const candidates = [
    SYSTEM_DECLARATION_PATH,
    path.join(xdg, "quay", "host-share.yml"),
    path.join(home, ".config", "quay", "host-share.yml"),
  ];
  // XDG_CONFIG_HOME may BE ~/.config (the default) — keep the resolution list free of a duplicate
  // entry so the reported candidate list is the paths actually tried (a duplicate reads as two
  // independent sources, which would mislead the "where was it read from" reading).
  return candidates.filter((p, i) => candidates.indexOf(p) === i);
}

function conservative(reason: string): HostShare {
  return { sharers: CONSERVATIVE_SHARERS, source: null, declared: false, fallbackReason: reason };
}

/** Parse + validate one declaration file's text. Throws on anything untrusted (the caller converts
 *  that into the conservative fallback with the reason preserved). */
function parseDeclaration(text: string): { sharers: number; maxTestConcurrency?: number } {
  const doc: unknown = YAML.parse(text);
  if (doc === null || doc === undefined) throw new Error("declaration file is empty");
  if (typeof doc !== "object" || Array.isArray(doc)) throw new Error("declaration file is not a YAML mapping");
  const obj = doc as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!(DECLARATION_KEYS as readonly string[]).includes(key)) {
      throw new Error(`unknown key '${key}' (valid keys: ${DECLARATION_KEYS.join(", ")})`);
    }
  }
  const out: { sharers: number; maxTestConcurrency?: number } = { sharers: CONSERVATIVE_SHARERS };
  let hasAny = false;
  if ("sharers" in obj) {
    hasAny = true;
    const v = obj.sharers;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1) {
      throw new Error(`'sharers' must be an integer >= 1 (got ${JSON.stringify(v)})`);
    }
    out.sharers = v;
  }
  if ("max_test_concurrency" in obj) {
    hasAny = true;
    const v = obj.max_test_concurrency;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1) {
      throw new Error(`'max_test_concurrency' must be an integer >= 1 (got ${JSON.stringify(v)})`);
    }
    out.maxTestConcurrency = v;
  }
  if (!hasAny) throw new Error("declaration declares no keys");
  return out;
}

/** Read the host-level share declaration. Never throws: an untrusted/absent declaration returns the
 *  CONSERVATIVE share with `declared:false` + `fallback_reason` (see the header contract). */
export function readHostShare(): HostShare {
  const candidates = hostShareCandidates();
  const missed: string[] = [];
  for (const candidate of candidates) {
    let text: string;
    try {
      text = fs.readFileSync(candidate, "utf8");
    } catch {
      missed.push(candidate);
      continue;
    }
    try {
      const parsed = parseDeclaration(text);
      return {
        sharers: parsed.sharers,
        ...(parsed.maxTestConcurrency !== undefined ? { maxTestConcurrency: parsed.maxTestConcurrency } : {}),
        source: candidate,
        declared: true,
      };
    } catch (e: unknown) {
      // A file EXISTS but cannot be trusted. Do NOT fall through to the next candidate (a broken
      // host-wide declaration must not be shadowed by a per-user one that happens to parse) and do
      // NOT fall back to the old nproc-shaped default.
      return conservative(`${candidate} is unreadable as a declaration: ${(e as Error).message}`);
    }
  }
  return conservative(
    missed.length === 0
      ? `no host share declaration (set ${HOST_SHARE_ENV_SEAM} or create ${SYSTEM_DECLARATION_PATH})`
      : `no host share declaration found (looked at: ${missed.join(", ")})`,
  );
}

function laneBudget(numerator: number, denominator: number, share: HostShare): number {
  const denom = denominator > 0 ? denominator : 1;
  return Math.max(1, Math.floor(numerator / (denom * share.sharers)));
}

/** The knobs whose EXPLICIT presence means "this workspace/caller has declared its own share of the
 *  host". Both name the SAME quantity (旋钮③ oversubscription — the 人 2026-11-06 per-project ruling
 *  used `max_oversubscription: 0.1875` = 24 lanes over the host's full core count, literally as
 *  「本机份额」), so when one is named the host-level DEFAULT stands down: the two mechanisms answer
 *  one question, and applying both double-counts the share (0.1875 ⇒ 24 lanes, then ÷ 8 sharers ⇒ 2
 *  lanes — a bound so tight it is the "压到 1 车道" failure the task forbids). An EMPTY string is
 *  unset (the bash `:-`
 *  convention every knob read in this kernel shares). */
const EXPLICIT_SHARE_ENV = ["RESOURCE_GATE_OVERSUBSCRIPTION", "QUAY_MAX_OVERSUBSCRIPTION"];

/** The host share that applies to a DEFAULT derivation, or null when an explicit per-workspace share
 *  declaration (see EXPLICIT_SHARE_ENV) stands the host-level default down. */
export function hostShareForDefault(): HostShare | null {
  for (const name of EXPLICIT_SHARE_ENV) {
    const v = process.env[name];
    if (v !== undefined && v !== "") return null;
  }
  return readHostShare();
}

/** Apply the host share to the MAIN-phase derivation. `numerator / denominator` is the pre-share
 *  lane expression ((nproc − in_use) × oversub over S). `share === null` ⇒ the host-level DEFAULT
 *  stood down (an explicit per-workspace share was already declared): the pre-share expression is
 *  returned unchanged. The declared `max_test_concurrency` CEILING is resolved separately by
 *  `declaredMainCeiling()` — it is a host-level CAP that binds every workspace, so it must not be
 *  skipped by the default's stand-down (see that function). */
export function applyHostShare(numerator: number, denominator: number, share: HostShare | null): number {
  if (share === null) return Math.max(1, Math.floor(numerator / (denominator > 0 ? denominator : 1)));
  return laneBudget(numerator, denominator, share);
}

/** The declared MAIN-phase ceiling (`max_test_concurrency`), or undefined when the declaration does
 *  not carry one (or cannot be trusted). AUTHORITATIVE and nproc-independent (AC5): a host-level
 *  ceiling is the operator's statement about THIS host, so it must not move when the core count is
 *  re-read — and, unlike the sharer DIVISION (a default for workspaces that declared nothing), a
 *  CEILING binds every workspace, so it is resolved BEFORE `hostShareForDefault()` can stand the
 *  default down. */
export function declaredMainCeiling(): number | undefined {
  return readHostShare().maxTestConcurrency;
}

/** Apply the host share to a non-MAIN derivation (the serial/lowconc phase budgets): divide by the
 *  declared sharer count and NOTHING else. The `max_test_concurrency` ceiling deliberately does not
 *  apply here — it names the spawn line's `--test-concurrency` value (the MAIN phase), and letting it
 *  also override the phase budgets would make one declared number govern three different knobs.
 *  `share === null` behaves as in applyHostShare. */
export function divideByHostShare(numerator: number, denominator: number, share: HostShare | null): number {
  if (share === null) return Math.max(1, Math.floor(numerator / (denominator > 0 ? denominator : 1)));
  return laneBudget(numerator, denominator, share);
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────────

const usage = `host-share.ts — the host-level share declaration read by the suite lane derivations

Usage:
  node --experimental-strip-types host-share.ts --json
      print the resolved declaration as JSON:
        { sharers, max_test_concurrency?, source, declared, fallback_reason?, candidates[] }
        declared:false + fallback_reason = the CONSERVATIVE fallback is in force (no trustworthy
        declaration was found); it is a distinct state from "read a declaration", never the same
        shape (硬规则 3b).
  node --experimental-strip-types host-share.ts --help

Resolution: ${HOST_SHARE_ENV_SEAM} (exclusive when set) → ${SYSTEM_DECLARATION_PATH} → $XDG_CONFIG_HOME/quay/host-share.yml → ~/.config/quay/host-share.yml

Exit codes: 0 ok (including the conservative fallback — a bounded suite always runs).`;

function main(argv: string[]): number {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(usage + "\n");
    return 0;
  }
  const share = readHostShare();
  const standDown = hostShareForDefault() === null;
  const out = {
    sharers: share.sharers,
    ...(share.maxTestConcurrency !== undefined ? { max_test_concurrency: share.maxTestConcurrency } : {}),
    source: share.source,
    declared: share.declared,
    ...(share.fallbackReason !== undefined ? { fallback_reason: share.fallbackReason } : {}),
    // false ⇒ an explicit per-workspace share declaration is present, so this host-level default is
    // NOT in force for the current env (the reading and the effective policy are two different
    // values — printing only `sharers` would let "not in force" read as "in force").
    applies_to_default: !standDown,
    candidates: hostShareCandidates(),
  };
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
  return 0;
}

if (isDirectEntry(import.meta, undefined, "host-share")) {
  process.exitCode = main(process.argv);
}
