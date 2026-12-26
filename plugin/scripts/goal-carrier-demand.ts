// goal-carrier-demand.ts — THE single reader for 「does any TRACKED goal criterion read <carrier>?」
//
// WHY THIS EXISTS (task gap-routine-semantic-dedup-scan-carrier-demand-reader-triplicate, routine
// `semantic-dedup-scan`, finding `carrier-demand-reader-triplicate`, runId
// `semantic-dedup-scan-1797939510011`): THREE routine modules each carried a BYTE-IDENTICAL
// 371-token body — `coldstart-carrier-routine.ts` (`readColdstartCarrierDemand`),
// `ready-pool-apply-overhead-ab-refresh-routine.ts` and `report-refresh-routine.ts`
// (`readCarrierDemand`) — differing only in the function name and in the module-local `CARRIER_REL`
// they compared against, and `task-semantic-routine.ts` already imported the report copy, making it
// the de-facto home by accident rather than by decision. A routine's assembly decision (「is my
// carrier in demand?」) is a FAIL-CLOSED three-state judgement; four copies is four places it can
// drift into wearing the same face as 「合格」 (硬规则 3b). The judgement now lives here ONCE and the
// carrier path is a PARAMETER, so the answer is a function of (workspace root, carrier path) and
// nothing else — each routine keeps only the path that is genuinely its own.
//
// THE CONTRACT THIS MODULE OWNS (the call sites therefore stop re-deciding):
//   · `present` — at least one `goals/*.md` record names the carrier IN ITS CRITERION (the field the
//     goal store actually runs) and `files` lists them.
//   · `absent` — there is no goal layer to make the carrier stale: no `goals/` directory (ENOENT —
//     ⛔ any OTHER errno is `unreadable`, not `absent`), an empty `goals/`, or no criterion naming
//     the carrier anywhere.
//   · `unreadable` — the QUESTION could not be answered: `goals/` could not be read, a record could
//     not be read, or a record's frontmatter is unparseable. ⛔ Never collapsed into `absent` — an
//     unreadable declaration is not a declaration that nobody needs the carrier (硬规则 3b), and
//     collapsing them would make an outage look exactly like 「no demand, routine off by default」.
//
// POSITION, NOT KEYWORD: a record that merely MENTIONS the path (an origin/expect paragraph, a
// comment) is not a reader — only the `criterion` string counts (硬规则 2). The cheap `text.includes`
// is a pre-filter only; the verdict comes from the parsed criterion.
//
// ⛔ The caller keeps `state` distinct from 「the routine should run」: this module answers ONE
// question and owns no defaults beyond the three states above.
import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

export type CarrierDemandState = "present" | "absent" | "unreadable";

export interface CarrierDemandRead {
  state: CarrierDemandState;
  /** The goal records whose criterion names the carrier (file names under `goals/`). */
  files: string[];
  reason: string | null;
}

/** Does any TRACKED goal criterion evaluate the carrier at `<root>/<carrierRel>`?
 *
 *  Three states, ⛔ never collapsed (see the module header): a `goals/` directory that could not be
 *  read must not read as "nobody needs the carrier"; a goal file whose frontmatter cannot be parsed
 *  is ALSO unreadable (an unreadable declaration is not an absent one); a `goals/` directory that
 *  does not exist at all is `absent` — a workspace with no goal layer has no criterion to make stale. */
export function readGoalCarrierDemand(root: string, carrierRel: string): CarrierDemandRead {
  const goalsDir = path.join(root, "goals");
  let names: string[];
  try {
    names = fs.readdirSync(goalsDir).filter((n) => n.endsWith(".md")).sort();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { state: "absent", files: [], reason: `no goals/ directory under ${root}` };
    return { state: "unreadable", files: [], reason: `goals/ could not be read — ${(e as Error).message}` };
  }
  if (names.length === 0) return { state: "absent", files: [], reason: "goals/ holds no .md records" };
  const hits: string[] = [];
  for (const name of names) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(goalsDir, name), "utf8");
    } catch (e) {
      return { state: "unreadable", files: [], reason: `${name} could not be read — ${(e as Error).message}` };
    }
    if (!text.includes(carrierRel)) continue;
    // The path must be in the CRITERION the goal store runs, not in an origin/expect paragraph: a
    // prose mention is not a reader (硬规则 2 — position, not keyword).
    let criterion: unknown;
    try {
      if (!text.startsWith("---")) continue;
      const end = text.indexOf("\n---", 3);
      if (end < 0) continue;
      criterion = (parseYaml(text.slice(3, end)) as Record<string, unknown> | null)?.criterion;
    } catch (e) {
      return { state: "unreadable", files: [], reason: `${name}: frontmatter is unparseable — ${(e as Error).message}` };
    }
    if (typeof criterion === "string" && criterion.includes(carrierRel)) hits.push(name);
  }
  if (hits.length === 0) return { state: "absent", files: [], reason: `no goals/*.md criterion reads ${carrierRel}` };
  return { state: "present", files: hits, reason: null };
}
