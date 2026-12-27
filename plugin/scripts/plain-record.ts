// plain-record.ts — PLUGIN-PATH RE-EXPORT of the kernel leaf (same convention as
// write-json-atomic.ts; task gap-routine-semantic-dedup-scan-asrecord-pair).
//
// The ONE definition lives at `packages/quay/src/kernel/plain-record.ts` — see that file: the
// byte-identical guard was declared on BOTH sides of the plugin/Core boundary, so a plugin-side home
// would need the `packages/**` → `plugin/**` reverse edge `plugin/scripts/import-graph-check.ts`
// ratchets at 0. This path exists for one reason: plugin scripts must reach the leaf with a
// FLAT-TRANSPORT-SAFE specifier.
//
// ⚠️ WHY THIS SHIM, rather than `gate-script-base.ts` importing the kernel path directly:
// `develop-deliver-tgz.sh` ships the verify closure to a remote `$HOME` as a FLAT set
// (`scp "${flat[@]}" "${target}:~/"`), so a shipped file sits at `$HOME/<basename>` and an import
// like `../../packages/quay/src/kernel/plain-record.ts` resolves OUTSIDE the shipped set — the
// selfcheck's own IMPORT-ESCAPES-REMOTE verdict (measured 2026-12-28 on this task). The identical
// problem was solved for writeJsonAtomic by shipping the kernel file under its basename and
// importing `./write-json-atomic.ts`: at the remote `./plain-record.ts` IS the shipped kernel leaf,
// and locally this re-export provides the same specifier. `transport_flat_files` ships the KERNEL
// leaf, ⛔ not this file — shipping both would put two different files at one remote name.
//
// The direction is plugin → kernel, NEVER the reverse. The build's `coreSrcAliasPlugin` re-points
// `packages/quay/src/**` specifiers onto the real Core source tree and inlines them, so a consumer
// needs no `packages/` tree.
//
// ⛔ Do not add logic here — a second implementation on this path is exactly the drift the
// single-definition move exists to prevent.

export * from "../../packages/quay/src/kernel/plain-record.ts";
