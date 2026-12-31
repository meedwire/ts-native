# RegExp (standard library global)

ECMAScript `RegExp` as a TypeScript runtime compiled in (`runtime/index.ts`),
woven when a source of the program or of a runtime has a regex literal, names
`RegExp`, or calls `match`/`matchAll`/`search` on a string.

- Backtracking matcher (continuation-passing) over the code points of the
  subject: classes, anchors, `\b`, groups (capturing, non-capturing, named),
  alternation, greedy/lazy quantifiers, back references, lookahead and
  lookbehind; flags `d g i m s u y` (`i` folds ASCII and Latin-1).
- What costs nothing when there is nothing to find: a text that no match can
  begin in is read where it is (`__ntsc_misses`), and only the others are copied
  to code points. A pattern is parsed once and shared by the RegExps of the same
  source and flags (`__ntsc_re_program`, the last 32).
- `exec`, `test`, `lastIndex`, `source`, `flags`, `toString`.
- `index` and `indices` (flag `d`) of what `exec`, `match` and `matchAll` give.
  The runtime keeps them in the head of the list (`flags`, VALUE_ABI), and the
  lowering sends the reads to it by type (`match-members.ts`): read only, and
  `undefined` in what `match` gives with the flag `g`. A match seen as another
  type, `{ index: number }`, does not have them.
- Lowering (`parser/lower.ts`): literals become `new __ntsc_RegExp(source,
  flags)`; `s.match/matchAll/search(x)` and `s.replace/replaceAll/split(re)`
  with a RegExp-typed argument call `__ntsc_regexp_string_*`.

- `\p{…}` and `\P{…}` with the flag `u`: general categories and
  Extended_Pictographic (`runtime/properties.ts`, a separate entry). `properties.ts`
  decides at compile time whether the program can have one, and only then the
  runtime and its table are woven; it also refuses the names that are not there.
  Names in `runtime/property-names.ts`; table made by
  `scripts/generate/gen-unicode-tables.ts`.

`m.groups` is in `runtime/groups.ts`, woven only when a source reads it (`nativeRegExp.groups`). `exec` calls it
to keep them, and the feature takes that call out of every other program (`withoutGroups`), which then has the runtime it had. The object is kept where the match keeps its `indices`, and it has no prototype.
Checked against Node: `language_regexp_groups` (+`_o2`).

Indices are in UTF-16 units. Not yet: `input` on match arrays,
`groups` on `indices` and as the last argument of the function of `replace`, the other Unicode properties (`Script=`,
`Alphabetic`…), full case folding, the `v` flag.

Contract: `feature.contract.json`.
