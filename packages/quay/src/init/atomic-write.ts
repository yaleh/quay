// packages/quay/src/init/atomic-write.ts — the atomic TEXT-file write shared by `init.ts` and its phase modules
//
// Extracted VERBATIM from packages/quay/src/init.ts (2026-12-20,
// gap-routine-architecture-analysis-init-ts-profiles-carrier-seam-3543-lines) so a phase module that
// writes its own carrier (`profiles-carrier.ts`) can reach the ONE atomic-write implementation
// WITHOUT importing the centre back — `import … from "../init.ts"` from an `init/` module would close
// the `.` ↔ `init` directory cycle that `packages/quay/test/directory-cycle.test.mjs` fails on.
//
// ⛔ This is not a second implementation: the body below is byte-identical to the function that lived
// in `init.ts`, which now imports it from here. The seam pin
// (`packages/quay/test/profiles-carrier.test.mjs`) asserts `init.ts` declares no private copy.

import fs from "node:fs";
import path from "node:path";

/** Write `content` to `filePath` atomically: a sibling temp file then a rename, so a reader never
 *  observes a half-written config (GOAL-029: 通过才原子写). */
export function writeFileAtomic(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, filePath);
}
