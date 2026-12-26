// canonical-namespace.ts — THE ONE declaration of which served-model namespace a workspace's
// semantic planes read and write (task gap-semantic-report-namespace-alignment, GOAL-923 S2).
//
// ── THE DEFECT THIS FILE REMOVES ────────────────────────────────────────────────────────────
// Three planes each carried their OWN default for the same value: the extraction routine
// (`loop.routines` entry / demand default), the warmup + cold-start drain (`--served-model` /
// `loop.semantic_warmup.served_model`) and the report run (`--model`). They all happened to write
// `unassigned`, so the coincidence was invisible — until a model report was started with
// `--model v4.1flash`: it read the cache under a namespace no object was written under, and
// `coverage.hit` was 0 while every carrier looked perfectly healthy. 1346 real objects sat under
// `unassigned`. That is the 「读不懂 ⇒ 伪装成空」 shape (硬规则 3b), not a report bug.
//
// ⇒ The value now has ONE declaration point: `loop.semantic_warmup.served_model` in the
//    workspace's `.quay/config.yml`, read by exactly this module and by nobody else's literal.
//    Absent ⇒ `DEFAULT_CANONICAL_SERVED_MODEL` (`unassigned` — a REAL namespace, not 「unknown」:
//    it never hits a real model's objects, and vice versa).
//
// ── WHY THE PARSED CONFIG IS ACCEPTED AS WELL AS A ROOT ────────────────────────────────────
// Every caller already has a parsed config or a workspace root. `parseCanonicalServedModel` is
// pure and used by readers that already loaded the YAML (`cli/semantic-warmup.ts`); the root
// reader exists for callers that do not (`cli/report.ts`, the MCP + serve faces, the routine) so
// that no caller re-implements 「find .quay/config.yml, parse it, pick a key」.
//
// ── NO FALLBACK ON A MALFORMED VALUE ───────────────────────────────────────────────────────
// A present-but-invalid value is an NAMED error (`error !== null`), never silently replaced by the
// default: 「我配了 v4.1flash」 and 「没配」 must not read the same (硬规则 3b/9).

import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import {
  CANONICALIZATION_VERSION,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_PROMPT_SCHEMA,
} from "./section-contract.ts";
import { MODEL_NAMESPACE_UNASSIGNED } from "./semantic-fingerprint.ts";

/** The config key that declares the canonical served-model namespace (for messages + readers). */
export const CANONICAL_SERVED_MODEL_KEY = "loop.semantic_warmup.served_model";

/** Where the declaration lives inside the workspace (relative to its root). */
export const CANONICAL_CONFIG_REL = path.join(".quay", "config.yml");

/**
 * The canonical namespace when the workspace does not declare one. `unassigned` is a REAL value —
 * the extraction plane's own name for 「no served model was declared」 — so a default workspace and
 * a real model are never conflated.
 */
export const DEFAULT_CANONICAL_SERVED_MODEL = MODEL_NAMESPACE_UNASSIGNED;

export interface CanonicalServedModelReading {
  /** The namespace value every semantic plane must use. */
  servedModel: string;
  /** `declared` ⇔ the workspace's own config supplied it; `default` ⇔ nobody declared one. */
  source: "declared" | "default";
  /** The config key this value is (or would be) read from — for messages. */
  key: typeof CANONICAL_SERVED_MODEL_KEY;
  /** The file consulted (absolute when read from a root; the relative path otherwise). */
  configPath: string;
  /** Non-null ⇔ a value was present but unusable. The caller must fail closed, never default past it. */
  error: string | null;
}

/** The four-field extraction namespace every semantic carrier records. */
export interface CanonicalExtractionNamespace {
  servedModel: string;
  promptSchema: string;
  extractionContract: string;
  canonicalizationVersion: string;
}

/**
 * Read the declaration out of an ALREADY-PARSED `.quay/config.yml` document.
 *
 * `loop.semantic_warmup` absent ⇒ the default. Present but not a mapping, or `served_model`
 * present but not a non-empty string ⇒ a named error (the default is NOT substituted).
 */
export function parseCanonicalServedModel(
  config: unknown,
  configPath: string = CANONICAL_CONFIG_REL,
): CanonicalServedModelReading {
  const base = { key: CANONICAL_SERVED_MODEL_KEY, configPath } as const;
  const empty: CanonicalServedModelReading = {
    ...base,
    servedModel: DEFAULT_CANONICAL_SERVED_MODEL,
    source: "default",
    error: null,
  };
  if (config === undefined || config === null) return empty;
  if (typeof config !== "object" || Array.isArray(config)) {
    return { ...empty, error: `${configPath}: the document must be a mapping` };
  }
  const loop = (config as Record<string, unknown>)["loop"];
  if (loop === undefined || loop === null) return empty;
  if (typeof loop !== "object" || Array.isArray(loop)) {
    return { ...empty, error: `${configPath}: 'loop:' must be a mapping` };
  }
  const section = (loop as Record<string, unknown>)["semantic_warmup"];
  if (section === undefined || section === null) return empty;
  if (typeof section !== "object" || Array.isArray(section)) {
    return { ...empty, error: `${configPath}: 'loop.semantic_warmup:' must be a mapping` };
  }
  const raw = (section as Record<string, unknown>)["served_model"];
  if (raw === undefined || raw === null) return empty;
  if (typeof raw !== "string" || raw.trim() === "") {
    return {
      ...empty,
      error: `${configPath}: '${CANONICAL_SERVED_MODEL_KEY}' must be a non-empty string (got ${JSON.stringify(raw)})`,
    };
  }
  return { ...base, servedModel: raw.trim(), source: "declared", error: null };
}

/**
 * Read the canonical declaration from a workspace root's own `.quay/config.yml`.
 *
 * No file ⇒ the default (a workspace that has not declared one is not an error). An unreadable /
 * malformed file is an `error` (the caller fails closed) — a silent default here would make
 * 「config is broken」 indistinguishable from 「config declares the default」.
 */
export function readCanonicalServedModel(root: string): CanonicalServedModelReading {
  const configPath = path.join(root, CANONICAL_CONFIG_REL);
  let raw: string;
  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") {
      return {
        servedModel: DEFAULT_CANONICAL_SERVED_MODEL,
        source: "default",
        key: CANONICAL_SERVED_MODEL_KEY,
        configPath,
        error: null,
      };
    }
    return {
      servedModel: DEFAULT_CANONICAL_SERVED_MODEL,
      source: "default",
      key: CANONICAL_SERVED_MODEL_KEY,
      configPath,
      error: `${configPath} cannot be read: ${(e as Error).message}`,
    };
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch (e) {
    return {
      servedModel: DEFAULT_CANONICAL_SERVED_MODEL,
      source: "default",
      key: CANONICAL_SERVED_MODEL_KEY,
      configPath,
      error: `${configPath} is not valid YAML: ${(e as Error).message}`,
    };
  }
  return parseCanonicalServedModel(parsed, configPath);
}

/**
 * The full four-field namespace for a served model — the SAME contract constants every extraction
 * object, warmup manifest and report manifest is keyed by. Callers must not re-assemble these.
 */
export function canonicalExtractionNamespace(
  servedModel: string | CanonicalServedModelReading,
): CanonicalExtractionNamespace {
  return {
    servedModel: typeof servedModel === "string" ? servedModel : servedModel.servedModel,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
}
