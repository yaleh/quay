// tasks-dir-resolve.ts — the ONE judge of "where is the task store of the workspace at <root>?".
//
// WHY THIS FILE EXISTS (routine `semantic-dedup-scan`, finding `resolve-tasks-dir-fork`, runId
// `semantic-dedup-scan-1798803948836`): two checkers each declared a `resolveTasksDir` for the same
// purpose and answered DIFFERENTLY on every input where it matters —
//   · extension-point-criteria-check.ts ran a bare regex over `.quay/config.yml` text
//     (`/^\s*tasks_dir:\s*…/m`). That regex cannot see provider selection: it takes the FIRST
//     `tasks_dir:` line in the file, whether it belongs to the enabled provider, to a DISABLED one,
//     to a foreign provider block, or to a commented/fenced line. It also resolved the value against
//     the given `--root` instead of the config's real `workspaceRoot`, so a root that is a
//     SUBDIRECTORY of the workspace (or a workspace discovered upward) resolved against the wrong
//     base.
//   · malformed-task-check.ts loaded the real config (`loadConfig` → `activeProvider` →
//     `loaded.workspaceRoot`), which is the product's own reading of the same question.
// Two spellings of "where is the store" is the drift class the routine exists to catch; the fix is
// not to pick one spelling but to have ONE (docs/proposals/exp5-crystallization-strategy.md:
// single source of truth + executable invariants).
//
// THE LOADER IS OURS, THE CONFIG IS THE TARGET'S. The dynamic import resolves
// `packages/quay/src/config.ts` from THIS checker's own repo (through `repo-root.ts`), not from
// `<root>`: the question is about the config FILE that lives at `<root>/.quay/config.yml`, while
// which code parses it is a property of the tool, not of the target. This matters for the real
// cross-workspace case — `--root <another project>` from a full source checkout. The pre-fix body
// imported the config MODULE from `<root>`; a target without a `packages/` tree therefore threw,
// fell through to the `<root>/tasks` fallback, and silently ignored that target's declared
// `tasks_dir` — the same "different answer on a relocated workspace root" defect, one layer down.
//
// THREE-STATE READING, NOT A BOOLEAN (硬规则 3b): the reading names WHICH arm produced the answer
// (`config` vs `fallback`) and carries the provider id / workspaceRoot it resolved against, so
// "the config pointed here" is never indistinguishable from "no config was found, so I guessed the
// conventional location". Callers that only need the path use `resolveTasksDir()`.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { repoRoot } from "./repo-root.ts";

/** Which arm produced the dir. `fallback` = no readable config / no `native` provider at `<root>`. */
export type TasksDirSource = "config" | "fallback";

export interface TasksDirReading {
  /** Absolute path to the task store. */
  dir: string;
  source: TasksDirSource;
  /** The provider whose `tasks_dir` won, or null on the fallback arm. */
  providerId: string | null;
  /** The config's own root (the dir CONTAINING `.quay/`), or null on the fallback arm. */
  workspaceRoot: string | null;
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolve the task store of the workspace at `<root>`, config-aware.
 *
 * Arms, in order:
 *   1. `<root>`'s `.quay/config.yml` declares a `native` provider with a `tasks_dir` ⇒
 *      `path.resolve(loaded.workspaceRoot, tasks_dir)` (`source: "config"`).
 *   2. otherwise — no config found upward from `<root>`, no `native` provider declared, no
 *      `tasks_dir`, or the product modules are unreachable (a shipped flat `$HOME` bundle has no
 *      `packages/`) ⇒ `<root>/tasks` (`source: "fallback"`), the store's own conventional default,
 *      matching loop-complete-task.ts / report-refresh-routine.ts.
 *
 * Never throws: an unreadable config is the fallback arm, not an exception. Callers that must
 * fail-closed on an ABSENT store check `fs.existsSync(reading.dir)` themselves (the two arms are
 * distinguishable here precisely so that choice stays theirs).
 */
export async function resolveTasksDirReading(root: string): Promise<TasksDirReading> {
  const fallback: TasksDirReading = {
    dir: path.join(root, "tasks"),
    source: "fallback",
    providerId: null,
    workspaceRoot: null,
  };
  try {
    const { loadConfig, activeProvider } = await import(
      pathToFileURL(path.join(repoRoot(MODULE_DIR), "packages/quay/src/config.ts")).href
    );
    const loaded = loadConfig(root);
    const provider = activeProvider(loaded, "native");
    const tasksDir = provider?.tasks_dir;
    if (typeof tasksDir === "string" && tasksDir.trim() !== "") {
      return {
        dir: path.resolve(loaded.workspaceRoot, tasksDir),
        source: "config",
        providerId: String(provider?.id ?? "native"),
        workspaceRoot: loaded.workspaceRoot,
      };
    }
  } catch {
    // no config / no `native` provider / product modules unreachable — the fallback arm below
  }
  return fallback;
}

/** The path-only form of {@link resolveTasksDirReading} (the common case). */
export async function resolveTasksDir(root: string): Promise<string> {
  return (await resolveTasksDirReading(root)).dir;
}
