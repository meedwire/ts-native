# RegExp (standard library global)

ECMAScript `RegExp` as a TypeScript runtime compiled in (`runtime/index.ts`),
woven when a source of the program or of a runtime has a regex literal, names
`RegExp`, or calls `match`/`matchAll`/`search` on a string.

- Backtracking matcher (continuation-passing) over the code points of the
  subject: classes, anchors, `\b`, groups (capturing, non-capturing, named),
  alternation, greedy/lazy quantifiers, back references, lookahead and
  lookbehind; flags `d g i m s u y` (`i` folds ASCII and Latin-1).
- `exec`, `test`, `lastIndex`, `source`, `flags`, `toString`.
- Lowering (`parser/lower.ts`): literals become `new __ntsc_RegExp(source,
  flags)`; `s.match/matchAll/search(x)` and `s.replace/replaceAll/split(re)`
  with a RegExp-typed argument call `__ntsc_regexp_string_*`.

Indices are byte offsets (the ts-native string contract). Not yet: `index`/
`input`/`groups` on match arrays, Unicode property escapes, full case folding,
the `v` flag.

Contract: `feature.contract.json`.
