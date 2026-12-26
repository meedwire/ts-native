# native:array

Implements native `Array.push`, `Array.pop`, and `length` reset for typed arrays via inline code generation, and the rest of `Array.prototype` plus spread in a TS runtime.

## Overview

Array methods are core JS, always active — no import statement required. The `features/array/resolve-pass.ts` transforms `arr.push(x)` and `arr.pop()` calls on typed arrays into `__ntsc_array_push_native` / `__ntsc_array_pop_native` intrinsics, which are then expanded inline by `emitNativeArrayPush` / `emitNativeArrayPop` in `runtime-core.ts`. Static `arr.length = 0` writes on typed arrays update the array size header directly.

## Array.prototype methods and spread (runtime)

`join`, `forEach`, `map`, `filter`, `some`, `every`, `find`, `findIndex`,
`reduce`, `indexOf`, `lastIndexOf`, `includes`, `slice`, `concat`, `reverse`,
`fill`, `shift`, `unshift`, `at`, `sort`, `findLast`, `findLastIndex`, `reduceRight`, `flat`, `flatMap`, `toReversed`, `toSorted`, `toSpliced`,
`with`, `copyWithin` and `toString` are TS
functions in `runtime/index.ts`. The
pass rewrites `xs.m(args)` on a value typed as an array into
`__ntsc_array_<m>(xs, args)`; `xs.push(...items)` becomes
`__ntsc_array_push_all`, `[a, ...xs]` and spread argument lists are built with
`__ntsc_array_append`, and `Array.isArray(v)` becomes the
`__ntsc_array_is_array` heap-kind test. The runtime is woven only when a source
calls one of these methods on an array or spreads (`collectBindings`).
Semantics follow ECMAScript for dense arrays; callbacks get
`(value, index, array)` and `thisArg`. Spread reads the source by index, so it
covers arrays only (not Set, Map or strings by code point).
`sort` is a stable merge sort in place: without a comparator elements compare
as strings (the relational helpers compare string contents), `undefined` goes
last and a NaN from the comparator counts as 0.
Checked against Node: `native_array_prototype_methods` and `language_array_sort`
(+`_o2`).

## Array ABI

Arrays use an indirect data buffer (like `String`):

- `kind @ +0`, `flags @ +8`, `shape @ +16`, `size @ +24`
- `capacity @ +32` (slot 0)
- `dataPtr @ +40` (slot 1) — pointer to separately `malloc`'d element buffer
- Elements: `*(dataPtr + i * 8)`, each a 64-bit `Value`

## Growth

When `push` exceeds capacity, the buffer is reallocated to `cap * 2` via `malloc` + `memcpy`. The header's `dataPtr` and `capacity` are updated in place; the array object pointer is stable.

`new Array<T>(n).fill(v)` lowers to `__ntsc_array_filled(n, v)` and `new Array<T>(...)` with its
elements to the literal; `new Array<T>(n)` alone does not compile (`parser/array-constructor.ts`).

`Array.from(items, map?)` (an array, a string, or an array-like `{ length }`)
and `Array.of(...items)` lower to `__ntsc_array_from` / `__ntsc_array_of` in
the array pass (the global `Array` only). Fixture `language_array_from_math_random`.

A spread is accepted in the arguments of any of them. A member the runtime does not have (`toLocaleString`, a method read without calling it) is a
compile error: the table is in `strict/lib-members.ts` and takes the methods from `ARRAY_METHOD_TO_RUNTIME` (`methods.ts`), so a new one is accepted when it is
registered there. Fixture `language_array_library`.
