// quay Core: ADR (Architecture Decision Record) store — a SEPARATE object kind
// from tasks (a Provider's own store, e.g. quay-native's store.js). An ADR is
// NOT a task: it has a DECISION lifecycle (proposed→accepted→superseded/
// deprecated, or rejected), never todo→done; it has NO parent/children/role;
// its id is a flat global ADR-NNN. A task is one-shot (executed once, then
// done); an ADR is a standing decision continuously applied.
//
// This store is deliberately independent of any task store (no shared task
// vocabulary): the ~5 lines of frontmatter parse/serialize are trivial, not
// load-bearing logic. It is a generic filesystem-frontmatter store with no
// dependency on a Provider's internals, so it lives in Core (`quay`), not a
// Provider package — a Provider that wants it (e.g. quay-native's own CLI/MCP
// verbs) imports it back as a declared dependency, never the reverse. The
// generic frontmatter/lock/filename plumbing — AND the whole write spine
// (gate → lock → read → merge owned keys → order → write → commit action →
// report a failed commit → read back) — IS shared, via
// frontmatter-store-base.js, with the sibling document-store.js and the meta
// store (routine finding `store-write-spine-triplicated`); only the SCHEMA
// (valid statuses, owned frontmatter keys, view-model shape, commit kind)
// stays independent per kind; see that module's header comment for why.
//
// ADR view-model: { id, title, status, date, supersedes, supersededBy, tags, body, updatedAt }
// Reserved (round-tripped verbatim, not yet consumed — next-pass enforcement):
//   applies-to (scope globs), enforcement (named quay gate `adr-<id>`).

import fs from "node:fs";
import path from "node:path";
import {
  parseFrontmatter,
  makeAssertSafeStatus,
  makeAssertSafeId,
  walkCarrierStore,
  getCarrierById,
  writeCarrier,
} from "./frontmatter-store-base.ts";
import { commitKindFile } from "./store-commit.ts";

export const VALID_ADR_STATUSES = ["proposed", "accepted", "superseded", "deprecated", "rejected"];

const ADR_ID_RE = /^ADR-\d{3,}$/;

// Frontmatter keys the view-model owns explicitly, IN SERIALIZATION ORDER (the write spine emits
// them first); everything else in the frontmatter (applies-to, enforcement, any future field) is
// preserved verbatim, after them.
const OWNED_KEYS = ["id", "title", "status", "date", "supersedes", "superseded-by", "tags"];

interface AdrFrontmatter {
  [key: string]: unknown;
  id?: string;
  title?: string;
  status?: string;
  date?: string | null;
  supersedes?: string[];
  "superseded-by"?: string[];
  tags?: string[];
  "applies-to"?: string[];
  enforcement?: unknown;
}

interface AdrFilter {
  status?: string;
  tag?: string;
  appliesTo?: string;
}

interface AdrViewModel {
  id: unknown;
  title: unknown;
  status: unknown;
  date: unknown;
  supersedes: unknown;
  supersededBy: unknown;
  tags: unknown[];
  appliesTo: unknown;
  enforcement: unknown;
  body: string;
  updatedAt?: number;
}

/**
 * @param {string} adrDir absolute path to the ADR directory (sibling of tasks/)
 */
export function createAdrStore(adrDir: string) {
  fs.mkdirSync(adrDir, { recursive: true });

  const assertSafeId = makeAssertSafeId("ADR", ADR_ID_RE, "ADR-NNN (>=3 digits)");

  const assertSafeStatus = makeAssertSafeStatus("ADR", VALID_ADR_STATUSES);

  // The kind's own parser: the SAME wording its read path emits, handed to the shared write spine
  // so a malformed EXISTING carrier is not silently overwritten either.
  function parse(raw: string) {
    try {
      return parseFrontmatter(raw);
    } catch {
      throw new Error("malformed ADR file: missing YAML frontmatter block");
    }
  }

  function toViewModel(frontmatter: AdrFrontmatter, body: string, updatedAt?: number): AdrViewModel {
    const vm: AdrViewModel = {
      id: frontmatter.id,
      title: frontmatter.title,
      status: frontmatter.status,
      date: frontmatter.date ?? null,
      supersedes: frontmatter.supersedes ?? [],
      supersededBy: frontmatter["superseded-by"] ?? [],
      tags: frontmatter.tags ?? [],
      // Surface the applies-to/enforcement fields reserved above (round-tripped
      // verbatim, previously unconsumed) — the "continuously applied" half.
      // Additive/non-breaking: absent → empty array / undefined, same
      // safe-default shape as supersedes/tags above.
      appliesTo: frontmatter["applies-to"] ?? [],
      enforcement: frontmatter.enforcement,
      body,
    };
    if (updatedAt !== undefined) vm.updatedAt = updatedAt;
    return vm;
  }

  // E3: minimal glob matcher for the `applies-to` consult surface — reuses Node's
  // built-in path.matchesGlob (no new dependency). Match if ANY of the ADR's
  // applies-to globs matches the given path.
  function appliesToMatches(appliesTo: unknown, targetPath: string) {
    if (!Array.isArray(appliesTo) || appliesTo.length === 0) return false;
    return appliesTo.some((glob) => {
      try {
        return (path as unknown as { matchesGlob(p: string, g: string): boolean }).matchesGlob(targetPath, glob);
      } catch {
        return false;
      }
    });
  }

  function get(id: string) {
    return getCarrierById<AdrViewModel>(id, {
      dir: adrDir,
      assertSafeId,
      parse,
      toViewModel: (frontmatter, body, updatedAt) =>
        toViewModel(frontmatter as AdrFrontmatter, body, updatedAt),
    });
  }

  // gap-store-list-all-or-nothing-unparseable-file-kills-whole-listing: the
  // TOLERANT walk — one unparseable carrier file poisons exactly its own entry,
  // never the whole listing. The MECHANICS (readdir → prefix → parse-in-try/
  // catch → {file,error} → stat mtime → projection → filter → id-sort) now live
  // ONCE in frontmatter-store-base.walkCarrierStore, shared with the document /
  // goal / meta siblings; only this kind's prefix, parser, projection and
  // filter predicates stay here (routine finding
  // store-listwithmalformed-four-copies, semantic-dedup-scan). The failure list
  // is the SAME `{ file, error }` shape the task board returns from
  // `listWithMalformed()` (gap-one-unparseable-task-takes-down-the-whole-board)
  // — so ONE predicate reads all kinds (DoD2/DoD3).
  function listWithMalformed(filter: AdrFilter = {}): {
    items: AdrViewModel[];
    malformed: Array<{ file: string; error: string }>;
  } {
    return walkCarrierStore<AdrViewModel>({
      dir: adrDir,
      filePredicate: (f) => f.startsWith("ADR-"),
      parse,
      toViewModel: (frontmatter, body, updatedAt) =>
        toViewModel(frontmatter as AdrFrontmatter, body, updatedAt),
      filters: [
        (a) => (filter.status ? a.status === filter.status : true),
        (a) => (filter.tag ? (a.tags || []).includes(filter.tag) : true),
        (a) => (filter.appliesTo ? appliesToMatches(a.appliesTo, filter.appliesTo) : true),
      ],
    });
  }

  // The plain ARRAY view of the SAME walk: one unparseable carrier file must
  // not take down the listing. Callers that must not lose a file — that need
  // to know WHICH file was skipped and WHY — use listWithMalformed().
  function list(filter: AdrFilter = {}) {
    return listWithMalformed(filter).items;
  }

  function write(id: string, { title, status, date, supersedes, supersededBy, tags, body }: {
    title?: string;
    status?: string;
    date?: string;
    supersedes?: string[];
    supersededBy?: string[];
    tags?: string[];
    body?: string;
  }) {
    // The WRITE SPINE (gate → lock → read → merge owned keys → order → write → action → commit →
    // report → read back) lives ONCE in frontmatter-store-base.writeCarrier, shared with the
    // document / meta siblings (routine finding store-write-spine-triplicated, semantic-dedup-scan).
    // What stays HERE is the ADR schema: its owned keys, its status default, its kind's commit
    // declaration. ⛔ Do not re-inline the spine in this file.
    return writeCarrier<AdrViewModel>({
      dir: adrDir,
      id,
      assertSafeId,
      assertSafeStatus,
      status,
      ownedKeys: OWNED_KEYS,
      slugFallback: "adr",
      parse,
      body,
      // Apply owned fields (preserving any reserved/unknown frontmatter keys).
      apply: (frontmatter) => {
        if (title !== undefined) frontmatter.title = title;
        frontmatter.status = status ?? frontmatter.status ?? "proposed";
        if (date !== undefined) frontmatter.date = date;
        if (supersedes !== undefined) frontmatter.supersedes = supersedes;
        if (supersededBy !== undefined) frontmatter["superseded-by"] = supersededBy;
        if (tags !== undefined) frontmatter.tags = tags;
      },
      // COMMIT-AFTER-WRITE (SPEC-store-commit-unification §4, 人 2026-09-08 裁定 2): the shared
      // wrapper `commitKindFile` (store-commit.ts) does the git work — ⛔ no git plumbing here.
      // `propagate` defaults "none": an ADR write rides the branch it lands on.
      commit: (fileName, action) => commitKindFile(adrDir, fileName, id, action, "adr"),
      storeLabel: "adr-store",
      readBack: () => get(id),
    });
  }

  return { list, listWithMalformed, get, write };
}
