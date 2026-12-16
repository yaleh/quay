// codebuddy-host-cli-lib.ts — the ONE way a plugin/scripts tool resolves and invokes the CodeBuddy
// HOST CLI with HOME / CODEBUDDY_CONFIG_DIR redirected.
//
// ── WHY THIS MODULE EXISTS (the finding it answers) ─────────────────────────────────────────────
// The semantic-dedup-scan routine filed `runcli-skeleton-pair` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1797437202012`, concept_key `semantic-dedup-scan|runcli-skeleton-pair`,
// verdict `divergent-implementation`): two plugin tools carried the SAME
// `spawnSync(bin, args, { encoding:'utf8', timeout, env:{...process.env, HOME, CODEBUDDY_CONFIG_DIR} })`
// skeleton, differing only in WHERE the three values came from — one read them off an `Options` bag
// per invocation, the other off module constants. Its requested action is exact: "parameterizing the
// source is the merge". So the source is now a PARAMETER (`HostCliScope`) and the body has one home.
//
// The 5b sweep (硬规则 5b: a fix at the reported instance is not a fix of the PRINCIPLE) — grep for
// the skeleton across `plugin/scripts/*.ts` found a THIRD carrier the finding never named:
//   · plugin/scripts/codebuddy-plugin-channel.ts   private `runCli(bin, args, o)`   (Options bag)
//   · plugin/scripts/codebuddy-plugin-install.ts   private `runCli(bin, args)`      (module constants)
//   · plugin/scripts/codebuddy-mcp-install.ts      private `runCli(args)`           (module constants + cwd)
// and the byte-identical private `resolveCli` in the first two (the routine's separately-filed
// `resolvecli-byte-identical-pair`). All three now import from here; the third one's `cwd` is a
// PARAMETER because it is a real difference, not a defect.
//
// ⛔ WHAT WAS DELIBERATELY LEFT ALONE (each is a DIFFERENT contract, not a copy — folding them in
// would change behavior):
//   · plugin/scripts/codebuddy-probe-lib.ts#runCodebuddy — the probe isolation runner. It ALSO sets
//     `CODEBUDDY_BASE_URL` to an unreachable loopback address (the model-service boundary) and
//     records every invocation. Reusing it for a real install would point the install at a dead
//     endpoint.
//   · plugin/scripts/host-doctor.ts#run — a generic spawn wrapper that already takes `env` as a
//     parameter; it is not the CodeBuddy-specific skeleton.
//   · plugin/scripts/gate-script-base.ts#runCli — spawns a NODE CLI entry (argv = node + the entry,
//     `--experimental-strip-types` for a `.ts`), returning argv/exit/stdout/stderr for evidence.
//     Different input (a node entry, not a host binary), different output (no `out` join).
//
// ── THE CONTRACT (behavior preserved byte-for-byte from the three merged bodies) ───────────────
//   · `resolveHostCli` — a candidate containing a path separator is used as given iff it exists
//     (⛔ NOT an X_OK check: the three carriers only tested existence for an explicit path); a bare
//     name is searched left-to-right on `$PATH` for an X_OK file. `null` = not found, which callers
//     turn into their OWN not-evaluated outcome (硬规则 3b: a missing binary is an absent reading,
//     never "0 plugins"/"not installed").
//   · `runHostCli` — spawns with `HOME` and `CODEBUDDY_CONFIG_DIR` REDIRECTED in the child env (the
//     isolation mechanism: a `plugin list` that reads the operator's real config while the install
//     went elsewhere reports a true fact about a DIFFERENT root), the caller's timeout, and the
//     optional `cwd`. `out` is stdout followed by stderr (the two plugin tools branch on the JOIN,
//     because the CLI prints failures on either stream); `error` is the spawn error's code, so a
//     spawn that never ran is distinguishable from one that ran and exited non-zero.
//
// Standing guard: `plugin/test/codebuddy-host-cli-lib.test.mjs` pins this contract AND sweep-scans
// `plugin/scripts` + `packages/<pkg>/src` (comment-masked) for the skeleton's fingerprint, asserting
// the carrier set is exactly this file — a private copy reappearing reds the suite instead of waiting
// for the routine's next round.

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

/** WHERE the child's environment and timeout come from — the parameter the finding asked for.
 *  `home` and `configDir` must be ABSOLUTE: the child inherits them verbatim as `HOME` /
 *  `CODEBUDDY_CONFIG_DIR`, so a relative value would depend on the child's `cwd`. */
export interface HostCliScope {
  /** `HOME` for the spawned CLI */
  home: string
  /** `CODEBUDDY_CONFIG_DIR` for the spawned CLI */
  configDir: string
  /** per-call timeout in ms */
  timeoutMs: number
  /** spawn cwd; OMITTED means "inherit this process's cwd" (the plugin tools' behavior). Only the
   *  MCP installer passes one, because `mcp add --scope local` writes relative to the cwd. */
  cwd?: string
}

/** One completed host-CLI invocation. `status` is `null` when the process died on a signal. */
export interface HostCliRun {
  status: number | null
  /** the spawn error's `code` (e.g. `ENOENT`), else `null` — a spawn that never ran is not a non-zero exit */
  error: string | null
  stdout: string
  stderr: string
  /** stdout THEN stderr, concatenated — the reading the plugin tools branch on */
  out: string
}

/** Resolve a host binary: an explicit path (one containing a separator) is used as given iff it
 *  exists; a bare name is searched on `$PATH`. `null` means not found — the caller's not-evaluated. */
export function resolveHostCli(candidate: string): string | null {
  if (candidate.includes(path.sep)) return fs.existsSync(candidate) ? candidate : null
  for (const dir of String(process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue
    const p = path.join(dir, candidate)
    try {
      fs.accessSync(p, fs.constants.X_OK)
      return p
    } catch { /* keep looking */ }
  }
  return null
}

/** Spawn the host CLI ONCE under the redirected HOME / CODEBUDDY_CONFIG_DIR of `scope`. */
export function runHostCli(bin: string, args: string[], scope: HostCliScope): HostCliRun {
  const r = spawnSync(bin, args, {
    ...(scope.cwd === undefined ? {} : { cwd: scope.cwd }),
    encoding: 'utf8',
    timeout: scope.timeoutMs,
    env: { ...process.env, HOME: scope.home, CODEBUDDY_CONFIG_DIR: scope.configDir },
  })
  const stdout = r.stdout ?? ''
  const stderr = r.stderr ?? ''
  return {
    status: r.status,
    error: r.error ? String((r.error as NodeJS.ErrnoException).code ?? r.error.message) : null,
    stdout,
    stderr,
    out: `${stdout}${stderr}`,
  }
}
