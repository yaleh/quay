// script-closure-copy.mjs — ONE implementation of "copy a script and its transitive RELATIVE-import
// closure into a fixture tree, preserving each file's repo-relative path".
//
// WHY THIS FILE EXISTS (measured 2026-12-28, task gap-routine-semantic-dedup-scan-asrecord-pair):
// five fixtures each carried their own copy of this walker, and every one of them wrote each closure
// member to the DESTINATION'S BASENAME:
//
//     fs.copyFileSync(src, path.join(root, "plugin", "scripts", path.basename(src)));
//
// That is correct only while every import stays inside the entry's own directory. The moment
// `plugin/scripts/gate-script-base.ts` gained `../../packages/quay/src/kernel/plain-record.ts` (this
// task's convergence of the plain-object guard onto the kernel leaf), every flattened fixture built a
// workspace in which that specifier resolves to a path that cannot exist. The helper (or the mutant,
// or the catalog) then exits 1 with ERR_MODULE_NOT_FOUND, and the TEST reports "the criterion is
// NOT-EVALUATED" / "the mutation did not go red" — a fixture defect wearing the shape of a product
// failure (硬规则 3b's mirror: 读不懂输入伪装成判据失败). 145 tests across 22 files failed this way.
//
// Preserving the repo-relative path makes the temp tree resolve every specifier exactly the way the
// real tree does, at any depth, for any future import. The fixtures then need no dependency list:
// a hand-written list is correct until the next import is added — the lesson the
// checker-mutation-cases/*.sh fixtures and capability-catalog.test.mjs each learned separately.
// This module is the ONE definition those five walkers now share (硬规则 5b: the defect is a cluster).
//
// ⛔ It copies BYTES, never rewrites a specifier: the file under test must be the SHIPPED text, or the
// fixture stops proving anything about production (硬规则 4 推论三).

import fs from "node:fs";
import path from "node:path";

/** Every relative module specifier in `text` — `from "./x"` covers `import {…} from`, `export … from`
 *  and `export * from`; the `import x` / `import("./x")` arms cover side-effect and dynamic imports.
 *  Both quote styles (git-runner.ts is single-quoted). Commented-out imports may match; they resolve
 *  to a nonexistent file and are skipped by the `fs.existsSync` guard, which is also how a genuinely
 *  missing import is left to surface as its own real error. */
const REL_SPEC_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.[^"'\n]*)\1/g;

/**
 * Copy `entryAbs` and its transitive relative-import closure into `root` at each file's
 * repo-relative path. Returns the copied entry's absolute path (callers execute THAT path).
 *
 * @param {string} entryAbs absolute path of the entry file (inside `repoRoot`)
 * @param {string} root     the fixture root to materialise into
 * @param {{repoRoot: string, seen?: Set<string>}} opts `repoRoot` is REQUIRED — a guessed root would
 *   silently write the tree somewhere the specifiers do not resolve. Pass one shared `seen` set to
 *   copy several entries without re-walking shared dependencies.
 */
export function copyScriptClosure(entryAbs, root, { repoRoot, seen = new Set() } = {}) {
  if (!repoRoot) throw new Error("copyScriptClosure: repoRoot is required (a guessed root can write the tree where specifiers do not resolve)");
  const entry = path.resolve(entryAbs);
  const queue = [entry];
  while (queue.length > 0) {
    const src = queue.pop();
    if (seen.has(src)) continue;
    seen.add(src);
    const rel = path.relative(repoRoot, src);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error(`copyScriptClosure: ${src} is outside the repo root ${repoRoot} — a fixture cannot model a cross-repo import`);
    }
    const dest = path.join(root, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    const text = fs.readFileSync(src, "utf8");
    for (const m of text.matchAll(REL_SPEC_RE)) {
      const dep = path.resolve(path.dirname(src), m[2]);
      if (fs.existsSync(dep) && fs.statSync(dep).isFile()) queue.push(dep);
    }
  }
  return path.join(root, path.relative(repoRoot, entry));
}
