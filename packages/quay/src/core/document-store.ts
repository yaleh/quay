// quay Core: managed-document store ("quay DOCUMENT-MANAGEMENT capability").
// A "document" is a SEPARATE object kind from both tasks (a Provider's own
// store) and ADRs (adr-store.js): it is a managed METHOD ARTIFACT (a skill, a
// methodology doc, a template) with its OWN draft→active→retired lifecycle —
// NOT a decision (adr-store.js's proposed→accepted→superseded/deprecated/
// rejected) and NOT a task (no parent/children/role, no todo→done). Reuses the
// SAME generic frontmatter/lock/filename-resolution mechanics as adr-store.js
// via frontmatter-store-base.js — mechanics are shared, schemas are not
// (mirrors adr-store.js's own ADR/task separation rationale). Lives in Core
// (`quay`), not a Provider package, for the same reason as adr-store.js —
// see that module's header comment.
//
// The load-bearing NEW capability this store adds: a `contracts` field — a
// list of self-verifying assertions `{ target: "self", type: "grep"|
// "not-grep", pattern, description }` — round-tripped verbatim here (this
// store does not itself evaluate them; contract-validator.js, Stage 3, does).
//
// Document view-model: { id, title, status, kind, contracts, body, updatedAt }

import fs from "node:fs";
import {
  parseFrontmatter,
  makeAssertSafeStatus,
  makeAssertSafeId,
  walkCarrierStore,
  getCarrierById,
  writeCarrier,
} from "./frontmatter-store-base.ts";
import { commitKindFile } from "./store-commit.ts";

export const VALID_DOCUMENT_STATUSES = ["draft", "active", "retired"];

const DOCUMENT_ID_RE = /^DOC-\d{3,}$/;

// Frontmatter keys the view-model owns explicitly, IN SERIALIZATION ORDER (the write spine emits
// them first); everything else is preserved verbatim, after them (forward-compat, same discipline
// as adr-store.ts).
const OWNED_KEYS = ["id", "title", "status", "kind", "contracts"];

interface DocFrontmatter {
  [key: string]: unknown;
  id?: string;
  title?: string;
  status?: string;
  kind?: string;
  contracts?: unknown[];
}

interface DocFilter {
  status?: string;
  kind?: string;
}

interface DocViewModel {
  id: unknown;
  title: unknown;
  status: unknown;
  kind: unknown;
  contracts: unknown[];
  body: string;
  updatedAt?: number;
}

/**
 * @param {string} docDir absolute path to the managed-documents directory
 */
export function createDocumentStore(docDir: string) {
  fs.mkdirSync(docDir, { recursive: true });

  const assertSafeId = makeAssertSafeId("document", DOCUMENT_ID_RE, "DOC-NNN (>=3 digits)");

  const assertSafeStatus = makeAssertSafeStatus("document", VALID_DOCUMENT_STATUSES);

  function toViewModel(frontmatter: DocFrontmatter, body: string, updatedAt?: number): DocViewModel {
    const vm: DocViewModel = {
      id: frontmatter.id,
      title: frontmatter.title,
      status: frontmatter.status,
      kind: frontmatter.kind,
      contracts: (frontmatter.contracts as unknown[]) ?? [],
      body,
    };
    if (updatedAt !== undefined) vm.updatedAt = updatedAt;
    return vm;
  }

  function get(id: string) {
    return getCarrierById<DocViewModel>(id, {
      dir: docDir,
      assertSafeId,
      parse: parseFrontmatter,
      toViewModel: (frontmatter, body, updatedAt) =>
        toViewModel(frontmatter as DocFrontmatter, body, updatedAt),
    });
  }

  // gap-store-list-all-or-nothing-unparseable-file-kills-whole-listing: the
  // TOLERANT walk — one unparseable carrier file poisons exactly its own entry,
  // never the whole listing. The MECHANICS now live ONCE in
  // frontmatter-store-base.walkCarrierStore, shared with the adr / goal / meta
  // siblings; only this kind's prefix, parser, projection and filter predicates
  // stay here (routine finding store-listwithmalformed-four-copies,
  // semantic-dedup-scan). The failure list is the SAME `{ file, error }` shape
  // the task board returns from `listWithMalformed()` (DoD2/DoD3).
  function listWithMalformed(filter: DocFilter = {}): {
    items: DocViewModel[];
    malformed: Array<{ file: string; error: string }>;
  } {
    return walkCarrierStore<DocViewModel>({
      dir: docDir,
      filePredicate: (f) => f.startsWith("DOC-"),
      parse: parseFrontmatter,
      toViewModel: (frontmatter, body, updatedAt) =>
        toViewModel(frontmatter as DocFrontmatter, body, updatedAt),
      filters: [
        (d) => (filter.status ? d.status === filter.status : true),
        (d) => (filter.kind ? d.kind === filter.kind : true),
      ],
    });
  }

  // The plain ARRAY view of the SAME walk: one unparseable carrier file must
  // not take down the listing. Callers that must not lose a file — that need
  // to know WHICH file was skipped and WHY — use listWithMalformed().
  function list(filter: DocFilter = {}) {
    return listWithMalformed(filter).items;
  }

  function write(id: string, { title, status, kind, contracts, body }: {
    title?: string;
    status?: string;
    kind?: string;
    contracts?: unknown[];
    body?: string;
  }) {
    // The WRITE SPINE (gate → lock → read → merge owned keys → order → write → action → commit →
    // report → read back) lives ONCE in frontmatter-store-base.writeCarrier, shared with the ADR /
    // meta siblings (routine finding store-write-spine-triplicated, semantic-dedup-scan). What stays
    // HERE is the document schema: its owned keys, its status default, its kind's commit declaration.
    // ⛔ Do not re-inline the spine in this file.
    return writeCarrier<DocViewModel>({
      dir: docDir,
      id,
      assertSafeId,
      assertSafeStatus,
      status,
      ownedKeys: OWNED_KEYS,
      slugFallback: "doc",
      body,
      apply: (frontmatter) => {
        if (title !== undefined) frontmatter.title = title;
        frontmatter.status = status ?? frontmatter.status ?? "draft";
        if (kind !== undefined) frontmatter.kind = kind;
        if (contracts !== undefined) frontmatter.contracts = contracts;
      },
      // COMMIT-AFTER-WRITE (SPEC-store-commit-unification §4, 人 2026-09-08 裁定 2): the shared
      // wrapper `commitKindFile` (store-commit.ts) does the git work — ⛔ no git plumbing here.
      // `propagate` defaults "none": a docs-managed write rides the branch it lands on.
      commit: (fileName, action) => commitKindFile(docDir, fileName, id, action, "docs-managed"),
      storeLabel: "document-store",
      readBack: () => get(id),
    });
  }

  return { list, listWithMalformed, get, write };
}
