// accessor.ts — the ONE implementation of "one page label by key" for the per-page label modules.
//
// WHY THIS FILE EXISTS (gap-routine-semantic-dedup-scan-i18n-label-accessor-x12, concept
// `semantic-dedup-scan|i18n-label-accessor-x12`): every page module in ./i18n/ carried its own copy
// of the same body — a `hasOwnProperty` guard, an unknown-key THROW and a `fillLabel` call —
// differing ONLY in which dictionary constant it read and which noun the error named. Twelve
// byte-identical bodies are not twelve decisions: they are one decision written twelve times, and
// every future fix to the guard, the throw or the fill would have had to be made eleven more times.
//
// WHAT STAYS SPLIT (the intended split, and why this file holds no words): each page keeps its OWN
// typed dictionary (`DASHBOARD_LABELS`, `BOARD_LABELS`, …) in its own module — one data module per
// page is the ROW 5~21 layout. Only the MECHANISM moves here; the dictionaries do not.

import { DEFAULT_LANG, type Lang } from "./lang.ts";
import { fillLabel } from "./fill.ts";

/** One dictionary row: the same rendered string in every closed language. */
export type LabelEntry = { en: string; zh: string };

/** A closed per-page dictionary — `Record<PageKey, LabelEntry>`. */
export type LabelDictionary<Key extends string> = Record<Key, LabelEntry>;

/** The shape every `<page>Label` export has. */
export type LabelAccessor<Key extends string> = (
  key: Key,
  lang?: Lang,
  params?: Record<string, string | number>,
) => string;

/** Build a page's `label(key, lang, params)` accessor over ITS OWN dictionary.
 *
 *  Unknown key ⇒ THROW (ROW 8's rule, same reason as `navLabel`): a sub-`Record<…>` roster makes the
 *  unknown-key arm unreachable from typed code, which is why the black-box tests read the roster
 *  directly and assert the throw through it. `hasOwnProperty` (not `in`) so an inherited object
 *  member never resolves as a label.
 *  Missing parameter ⇒ THROW via `fillLabel` (ROW 6) — a caller that forgets `{cap}` must not ship a
 *  page rendering its own template syntax. */
export function makeLabelAccessor<Key extends string>(
  labels: LabelDictionary<Key>,
  noun: string,
): LabelAccessor<Key> {
  return function label(
    key: Key,
    lang: Lang = DEFAULT_LANG,
    params?: Record<string, string | number>,
  ): string {
    const entry: LabelEntry | undefined =
      Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : undefined;
    if (entry === undefined) {
      throw new Error(`serve-i18n: unknown ${noun} key ${JSON.stringify(key)} — the dictionary has no label for it`);
    }
    return fillLabel(entry[lang], params ?? {});
  };
}
