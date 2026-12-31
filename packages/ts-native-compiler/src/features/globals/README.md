# native:globals — global conversion and number functions

`Number()`, `parseInt`, `parseFloat`, `isNaN`, `isFinite`, the statics
`Number.isNaN/isFinite/isInteger/isSafeInteger/parseInt/parseFloat` and
`Math.abs/round/trunc/sign`, with ECMAScript semantics. They are language
globals (no import). Lowering rewrites a call of the lib global (checked with
the type checker, so a user binding of the same name is left alone) into its
function in `runtime/index.ts`; the runtime is woven only when a source calls
one of them.

`Math.sin/cos/tan/asin/acos/atan/atan2/cbrt/hypot/imul/clz32` live in `runtime/math.ts`, woven only when called:
fdlibm's algorithms in double arithmetic, no libm, so every system prints the same digits. Past 2^20 quarter turns sin/cos/tan
lose digits. `Math.sinh/cosh/tanh/asinh/acosh/atanh/expm1/log1p/fround` live in `runtime/math-hyperbolic.ts`, also woven only when called:
at most one unit of the last digit away from V8 (30 000 values), `fround` exact. A function of `Math` read as a value
(`xs.map(Math.floor)`) is refused at the type check (`strict/lib-members.ts`): write `(x) => Math.floor(x)`.
Checked against Node: `language_math_angles`, `language_math_hyperbolic` (+`_o2`).

Unary `+x`/`-x` of an operand that is not number-like lowers to
`__ntsc_to_number(x)` (negated for `-`), the same ToNumber as `Number(x)`
(`language_unary_to_number`). `String(x)` lowers to `"" + x`, `Boolean(x)` to `!!x`; `Math.floor/ceil/max/min`
are emitter intrinsics; `Math.PI`/`Math.E` are constants.

`Number(text)` follows StringToNumber: surrounding white space (including
U+00A0, U+FEFF, U+2028/2029), `0x`/`0o`/`0b`, `Infinity`, exponents; an empty
text is 0 and anything else is NaN. Every number read is the double nearest to
the text, ties to even (`runtime/number-read.ts`, which `JSON.parse` uses too):
up to 15 digits and |exponent| <= 22 it is one division or product; past that a
product of about 100 bits, whose error is known, and the exact comparison with
the middle of two doubles (`runtime/limbs.ts`) only when that error leaves two
answers. Checked against Node: `language_number_text_rounding` (+`_o2`).

Checked against Node: `language_logical_assignment_and_conversions` (+`_o2`).

`String.fromCharCode(...)` and `String.fromCodePoint(...)` lower to
`__ntsc_string_from_char_code` / `__ntsc_string_from_code_point`. A ts-native
string is UTF-8 bytes, so each code becomes its UTF-8 encoding:
- `fromCharCode` takes UTF-16 code units (ToUint16). A surrogate pair is one
  code point; a lone surrogate becomes U+FFFD.
- `fromCodePoint` throws a RangeError for anything but an integer in
  0..0x10FFFF.

Checked against Node: `language_string_from_code` (+`_o2`).

`encodeURIComponent`/`encodeURI`/`decodeURIComponent`/`decodeURI` lower to
`__ntsc_encode_uri_component`/`__ntsc_encode_uri`/`__ntsc_decode_uri_component`/`__ntsc_decode_uri`
(ECMAScript's Encode/Decode over the string's UTF-8 bytes): a byte outside the
unescaped set is `%XX` (uppercase), `decodeURI` keeps an escaped reserved
character (`;/?:@&=+$,#`) as its escape, and each escape group must decode to
one well-formed UTF-8 sequence (`__ntsc_string_utf8_sequence` of native:string),
or `URIError: URI malformed`. Only calls are lowered: the global as a value is
not. native:url and native:querystring call these (KNOWN_ISSUES §180).
Checked against Node: `language_uri_component_globals` (+`_o2`).

`Object.keys/values/entries/assign/hasOwn/fromEntries` lower to `__ntsc_object_*` of the
runtime, and `for (k in v)` over anything but an object literal (or
native:objects' `getObject()`) lowers to a `for...of` over
`__ntsc_object_for_in_keys(v)`. Both walk the OWN enumerable keys at run time in
ECMAScript order: array (and string) indices, then integer keys ascending, then
the rest in insertion order. A class instance lists its fields: its methods
(copies of the class's `__methods`) and the internal `__class` are not own
enumerable properties. `for...in` over null/undefined does not run;
`Object.keys(null)` throws the TypeError. No prototype chain is walked. A
literal's `__proto__: null` creates no key (it only sets the prototype in JS),
other `__proto__: v` values are still an ordinary key. Checked against Node:
`language_object_statics` (+`_o2`).

`{ a, ...x, b }` lowers to `__ntsc_object_put(__ntsc_object_spread({ a }, x), "b", b)`. Between two plain objects of
compiled shapes the copy goes by position: the pairing of the two shapes is worked out once and kept; anything else goes by key. A literal that
begins with a spread and whose type is a type parameter (or is made of one, `isOpenType` of `parser/type-is.ts`) has no fields to be laid out by, and lowers to
`__ntsc_object_spread_open(x)`: a whole copy of the first source, shape and all (`__ntsc_object_twin`), or the copy by key. What runs at each copy and at each
`Object.keys`/`values`/`entries` is made of functions of the numeric lane (`__ntsc_copy_run`, `__ntsc_copy_whole`, `__ntsc_list_run`): a value of another kind
in one of them takes it out of the registers and makes it four times slower; `NTSC_NUM_LANE_STATS=1` tells. Each
spread copies x's own enumerable keys in order, later ones win, values are
evaluated left to right, null/undefined spread nothing. A typed layout keeps
its type's key order, so `Object.keys` of a merged typed object may list the
keys in the type's order instead of insertion order (values and presence are
right). Checked against Node: `language_object_spread` (+`_o2`).

`{ a, ...rest }` lowers to `__ntsc_object_rest({}, x, "\u0001a\u0001")`: the same copy, without the keys of the text. Its plans are in the same table, with
the address of the constant text in the place of the target shape. Checked against Node: `language_object_rest_runtime_keys` (+`_o2`).

`Math.random()` lowers to `__ntsc_math_random`: xorshift128 on four 32-bit
words, 53 random bits per number, seeded once from two allocations' addresses
(ASLR). It is not a source for secrets, and it does not read the clock: this
runtime is in every program that converts numbers.

## Each one woven only when a source calls it (`library.ts`, 2026-12-28)

`PIECES` finds the call by its symbol and weaves one file of `runtime/`; a program without it stays the same, byte for byte. The forms that the types do not
prove are refused in `strict/library-forms.ts`, with what to write instead (KNOWN_ISSUES §640 to §644).

| Call | Runtime | What is taken |
|---|---|---|
| `Object.groupBy` | `group-by.ts` | any list or iterable; the keys in the order of JavaScript |
| `hasOwnProperty`, `Object.prototype.hasOwnProperty.call(o, k)` | `own-property.ts`, `own-key-raw.ts` | a plain object answers from its descriptor; the rest goes to `Object.hasOwn` (`index.ts`) |
| `text.concat(...parts)` | `string-concat.ts` | a list of texts; without a spread it is `+` |
| `Object.freeze` | `frozen.ts` | plain objects, instances, lists, errors; `parser/frozen-writes.ts` makes each write of the program ask before |
| `structuredClone` | `clone.ts`, `clone-words.ts` | data: the copy is a message of `features/threads/runtime/message.ts`, read back by a loop of its own, so that a program with threads carries nothing of it |
| `Object.create(null)`, `getPrototypeOf`, `setPrototypeOf`, `Object.prototype` | `prototype.ts` | what `object-forms.ts` says; a prototype is a thing to compare, never to read or to write |
| `new Error(m, { cause })`, and the other errors of the language | `error-cause.ts` | the option written in the call; an object made before it, and a class of the program that extends an error, are refused |

`Object.is` is in `runtime/index.ts`, and it is `===` when the type of a side has no 0 and no NaN; `Object.defineProperty` with `value` is a write
and has no runtime.

A new piece is a file of its own, never one more function in `runtime/index.ts`: a function that nobody calls leaves the binary, but the texts and the variables of a
woven file stay, and what it calls comes along. Frozen and without prototype are bits 0 and 1 of the size that the collector keeps before the object.

Checked against Node: `language_object_is_group_by`, `language_object_freeze`, `language_structured_clone`, `language_object_prototype`, `language_error_cause` (+`_o2`).

## Globals as values (2026-10-03)

`Number`, `String`, `Boolean`, `parseInt`, `parseFloat`, `isNaN`, `isFinite`
and the URI globals read as values (`xs.map(Number)`, `.filter(Boolean)`) lower
to the runtime function their call uses (`GLOBAL_FUNCTION_VALUES`;
`__ntsc_string_of`/`__ntsc_boolean_of` for String/Boolean). `Number.MAX_SAFE_INTEGER`,
`MIN_SAFE_INTEGER`, `EPSILON`, `MAX_VALUE`, `MIN_VALUE` are literals and
`POSITIVE_INFINITY`/`NEGATIVE_INFINITY`/`NaN` the globals (KNOWN_ISSUES §187).
Checked against Node: `language_global_functions_as_values` (+`_o2`).

## `AggregateError` (2026-10-03)

`new AggregateError(errors, message)` is a native error (built-in index 7):
the lowering evaluates `errors` first, builds the native error with the second
argument as its message and calls `__ntsc_aggregate_error_init(errors, error)`,
which sets `errors` to the iterable's values (an array, or a string's
characters) or throws V8's `... is not iterable (cannot read property
Symbol(Symbol.iterator))` TypeError (KNOWN_ISSUES §193). Checked against Node:
`language_aggregate_error` (+`_o2`).

## `Function.prototype.bind` (2026-10-02)

`__ntsc_function_bind(target, thisValue, bound)` returns `(...args) => target.apply(thisValue, [...bound, ...args])`. The runtime is woven when a source calls a member named `bind`, and the lowering only rewrites the lib's `bind` (KNOWN_ISSUES §120).
