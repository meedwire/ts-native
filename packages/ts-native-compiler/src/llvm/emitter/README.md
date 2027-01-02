# Emitter LLVM (Composição Interna)

## Objetivo
Esta pasta contém a composição interna do emitter LLVM/ASM com **paridade de comportamento** em relação ao monolito anterior.

Contrato principal:
- Não quebrar API pública de `/packages/ts-native-compiler/src/llvm/emit.ts`.
- Manter resultado equivalente para fixtures `run` e `compile`.
- Tratar mudanças comportamentais como exceção (explicitadas em issue/PR).

## Mapa de responsabilidades
- `program.ts`: orquestra pipeline (`context -> expr/statements -> runtime`) e exports internos.
- `live.ts`: o que uma emissão deixa para a próxima, quando o programa muda enquanto roda (`HOT_RELOAD.md`); fora de `--live` não faz nada.
- `context.ts`: estado compartilhado, contratos internos e utilidades base.
- `program-functions.ts`: as funções do programa; perguntar por uma do runtime que o corte de declarações sem uso tirou para a compilação.
- `scope.ts`: pilha léxica de símbolos.
- `slots.ts`: alocação/leitura/escrita de slots globais/frame.
- `expr.ts`: emissão de expressões (`emitExpr`).
- `statements-core.ts`: `decl`, `expr`, `if`, `break`, `continue`.
- `statements-loops.ts`: `for`, `forIn`, `forOf`, `while`, `doWhile`, `switch`.
- `statements-exceptions.ts`: `try`/`throw` e hooks para main/função.
- `statements-functions.ts`: emissão de função e statements de escopo de função.
- `runtime-console.ts`: `native:console`, `expect(...).toBe(...)` output e formatação de saída.
- `runtime-values.ts`: helpers puros de formatação/serialização textual.
- `value-tags.ts`: helpers canônicos para decisões `truthy/nullish` e coerência de controle de fluxo.
- `text-join.ts`: os pedaços de `a + "/" + b + c` e de um template, e `ntsc_text_join`, que faz deles um texto só.
- `runtime-helpers.ts`: helpers finais de runtime (ex.: `_ntsc_strcat`).

## Regras de dependência (para evitar acoplamento circular)
- `program.ts` pode importar qualquer módulo da pasta.
- `expr.ts` não deve importar módulos de `statements-*`.
- `statements-*` podem depender de `context.ts`, `slots.ts`, `runtime-values.ts`.
- `runtime-values.ts` deve permanecer puro (sem `AssemblyBuilder`).
- `runtime-helpers.ts` não deve conhecer IR; recebe apenas `EmitterContext`.

## Como evoluir sem regressão
1. Identifique o domínio correto antes de editar.
2. Preserve labels/símbolos já validados em fixtures.
3. Se criar utilitário compartilhado, colocar em `context.ts`, `slots.ts` ou `runtime-values.ts`.
4. Evite adicionar estado duplicado (usar `EmitterContext`).
5. Documente comportamento novo em `documentation/reference/FEATURE_MATRIX.md` e `feature-matrix.json` quando aplicável.

## Checklist obrigatório (local)
1. `bun run check:compiler:quick`
2. `bun run check:compiler`
3. Smoke adicional quando mexer em exceções/funções:
- `bun run cli.ts compile fixtures/checks/classes/class_export_import/index.ts -o /tmp/ntsc-class-export-import`
- `bun run cli.ts compile fixtures/checks/modules/module_reexport_named/index.ts -o /tmp/ntsc-module-reexport-named`

## Template para novo módulo interno
Todo novo arquivo em `emitter/` deve começar com:
- responsabilidade curta,
- referência a este README,
- fronteira explícita do que ele **não** deve fazer.

Exemplo de cabeçalho:
```ts
/**
 * Emite X no domínio Y.
 *
 * Veja `./README.md` para contratos de manutenção e paridade.
 * Não deve conhecer Z.
 */
```

### Binary expression operand identity

The legacy temporary pool can wrap after a nested right operand. Allocate the
binary destination and restored left operand with `allocTempReg` excluding that
live right operand; the left operand also excludes the destination. A `pop` or
fast-path guard must never overwrite the right operand before consuming it.
Preserve the existing release/return order: globally recycling the destination
into the oldest operand changes legacy lifetimes and was proven to regress ARM
layout fixtures. `x86-nested-binary.test.ts` executes 155 dynamic rotations through
the generated C ABI; `ts_native_ui_display_none_not_flex_item` is the ARM
compatibility canary for this seam.

### Temporaries of the module and the value of a `return`

`allocFrameSlot` outside of a function takes a slot of `main`'s frame, up to `MODULE_FRAME_SLOT_LIMIT` for each top-level
statement, whose places the next one uses again under another name (hints of type and shape are kept by name). A static cell
would be a root of the collector for the whole life of the program; only what is over the limit is one.

A `return` that waits for a `finally` keeps its value in the frame, one slot for each `return`: the `finally` may enter the
function again, or leave by a `return` of its own. `frame-planner.ts` counts a copy of the `finally` for each jump out of the
`try`, as the emitter writes it. Fixtures: `finally_return_reentrant`, `gc_module_first_value.ts`.

### A method that is not on the value (`IRCall.builtin`)

`builtin.test` and `builtin.call` are asked only after the read gave no function: the receiver goes to the slot of the environment on that branch alone, so a call that
finds its method has the same instructions as before. `value.m?.()` asks `test` where it would skip. The frame planner counts one more slot for such a call.

### Runtime allocation results and saved temporaries

A helper that pushes temporary registers before allocation must preserve the
returned pointer independently before popping them: on x86_64, a temporary may
occupy the ABI return register `rax`. `emitJsonObjectKeysHelper` uses a frame slot
for this seam, then reloads the count independently. `json-stringify-abi.test.ts`
executes empty, two-key and six-key JSON objects on ARM64 and x86_64/Rosetta.

The single-byte string fallback materializes its length after `allocRaw`, because
an allocator may overwrite caller-saved temporaries that held the constant `1`.
The ASCII intern table must not hide this fallback defect: `string-byte-abi.test.ts`
exercises all 256 bytes, including NUL and high bytes, through native shared GC.

### Property assignment across receiver evaluation

An already evaluated RHS must survive helper calls while computing a nested
receiver. Saves use paired pushes/pops to maintain SysV 16-byte call alignment.
`emitPropertyWrite` saves it before receiver evaluation; Assignment also
preserves its expression result across the write helper. Class environment receiver
hops are synthetic for typed AST/IR chain depth. `class_nested_assignment` executes
nested string/number writes, indexed class fields and an assignment result.
Compound member assignments stage the receiver, computed key, previous value,
RHS and result in frame slots. The emitter reads the property before evaluating
the RHS, then writes through the staged receiver/key; each source operand is
evaluated once. The frame planner reserves these slots, including for nested
calls. `indexed_compound_bitwise` checks both evaluation counts and results.

`in` stages key and receiver once, converts the key only after both source
expressions, and calls `ntsc_has_property`. A normal read cannot substitute for
this check because a present field can contain undefined. Shape descriptors
append one optional metadata pointer after their key pairs; typed optional
fields use it to test presence bits. Keep the key pair stride unchanged for
existing lookup and inline-cache paths. `in_operator_basic` runs both native
64-bit backends.

### Closure calls require their runtime trap

Every emitted dynamic closure call references `ntsc_trap_not_function`; it must
mark `dynamic.heapCore` independently of source property access or try/throw.
`native_string_public_alias_no_throw` is the executable canary for aliased helper
calls without unrelated runtime capabilities masking the dependency.

The trap never returns: it throws a `TypeError` (message in arg0 when the program has try/throw,
`ctx.currentJmpBufBssAdded`) or aborts with exit 1. Do not make it return `undefined` again;
`call_non_function_throws` is the canary.

### Numeric property updates

Prefix/postfix `++` and `--` evaluate the receiver and computed key once, preserve
the converted old Number across the read/write helpers, and return the new/old
Number respectively. An absent indexed read returns NaN for postfix; the tagged
integer fast path has no helper calls or allocation. Use the canonical Number
helpers for fractional values and overflow.
Preserve proven `typedDispatch` offsets; an unproved class layout must keep the
generic property path. `property-updates.test.ts` checks IR, cost and execution
on ARM64 and x86_64; the fixture also runs with the integer fast path disabled.

### Source return facts

`returnTypeSource: "checker"` makes the source signature authoritative at call
sites, including mixed unions represented by the simple `unknown` hint. Never
infer number merely because a lowered field load has no local type information.
Number returns may retain the IR's fractional refinement; string returns must
still select concatenation after field lowering. Synthetic functions without a
checker use conservative IR inference. `typed-contract.test.ts` checks native
call behavior, optional/implicit undefined and the getters' allocation cost.
Function fallthrough assigns undefined immediately before the epilogue label;
explicit returns jump to that label with their saved result. Bare return assigns
undefined and preserves it through pending finally blocks.
An explicit return leaving `try` must save its evaluated value before restoring
the exception handler, even when there is no `finally`: on x86_64 the restore
can use the ABI return register. Reload the value after all scope exits and
before jumping to the epilogue. `exception-return.test.ts` checks both backends.
After an exception enters a `catch`, that body remains an exception region until
its `finally` runs. Reinstall `setjmp` in the same activation record before
executing catch code; a direct or callee throw then reaches `finally` and
propagates to the outer handler. A throw in `finally` replaces the pending
exception. `exception-rethrow-finally.test.ts` checks both backends.
`break` and `continue` leaving a try or catch run each exited finally from
inside out before jumping to the loop target. A jump confined to a loop inside
the catch leaves that finally pending. Return emission also removes each frame
progressively while running its finalizer, so a break/continue inside finally
can replace the pending return without re-entering that finalizer.
`exception-jump-finally.test.ts` and `exception-return-jump.test.ts` check both
backends.

`Call` with an `OptionalChain` callee guards the receiver before the property
read and before argument evaluation. It evaluates the receiver once, binds the
method to that same value, and emits `undefined` on the nullish path. The
guard also applies inside `finally`; `optional_method_finally.ts` runs on
Darwin ARM64 and x86_64 and checks receiver, `this`, and argument counts.

Calls through a closure have unknown target arity at emission time. Materialize
`undefined` for every omitted parameter position up to the greatest declared TS
function arity in the compilation, including outgoing stack slots beyond the
argument registers. The callee reads these values before applying defaults;
filling registers alone leaves a seventh x86_64 ABI argument as stack garbage.
Known direct calls retain their exact parameter count. This adds only the
required aligned outgoing stack reservation and one store per omitted stack
position to a closure call; no heap allocation. `omitted-stack-argument.test.ts`
checks static, aliased, and two-stack-position defaults on both 64-bit backends.

### Integer foreign ABI

An imported `"use raw"` function exported with `abi.c(fn)` must keep integer
and pointer arguments and return values as machine words in its C entry wrapper.
`abi.c(fn);` is a validated top-level registration (the only C ABI export form;
`@abi("c")` was removed): it gives the named function `rawAbi: "c"` metadata and
emits no runtime registration call. Preserve that metadata through lowering and
imports. Do not apply the Value-lane JNI/C normalization to that wrapper. A
direct TS call to any `abi.c` export is rejected during lowering; use
`foreign.addressOf` and `foreign.indirect` for an explicit C call. The
`abi_raw_import_c_boundary` canary runs on ARM64/x86_64, including a value above
29 bits, a pointer roundtrip and three distinct U16 writes in three-pointer
`for` loops using `++` and `--`. It inspects
the whole function for Value boxing and numeric runtime helpers. While emitting
statements inside a function frame, keep the lane selected by the function
declaration: transformed `for` children may not retain `rawLane`. Reset the
lane per statement only at top level. JNI and Value ABI wrappers retain their
own contracts.
Raw scalar `PrefixIncDec` and `PostfixIncDec` update the word directly; do not
unbox/box their loop counter.
Raw relational `i32`/`isize` operands carry signed-comparison metadata from
lowering, including locals inferred from those parameters. Legacy raw `number`
and `ptr`/`usize` comparisons remain unsigned; unsigned wins for mixed operands.
`abi_raw_signed_comparison` executes a descending `i32` loop on ARM64/x86_64 and
checks signed versus unsigned condition codes on ARMv7, including an address
above bit 31. Do not change every raw comparison to signed: the GC uses legacy
raw numbers for pointers on ARM32.
Value relational operators (`<`, `<=`, `>`, `>=` outside the raw lane) compare
the Value words inline only for two booleans; every other pair calls
`ntsc_number_{lt,le,gt,ge}_runtime` (after the tagged-integer fast path). The
helpers compare two strings by content (`L_ntsc_value_string_order`: UTF-16 order,
then length) and anything else by ToNumber. Do not route string operands to a
word compare: it orders strings by address
(`language_string_relational`).
A call whose callee is an `Identifier` takes the direct path to the function
declaration (`bl __ntsc_fn_<name>`) only when `symtab` has no binding of that
name: a local, parameter or captured binding shadows the declaration, as on a
read of the identifier (`language_scope_shadowing`). The same holds for the
call's return type in `isStringLike`/`inferVarType`: a shadowed name takes the
type recorded for its slot (`functionValueReturnTypesBySlot`), never
`functionReturnTypes` of the declaration.
`typeof` folds to a constant only for literals, closures and a function
declaration name; `typeof <variable>` is always read at run time. The slot's
`varTypes` entry records the last assignment EMITTED, not the one that ran
(branch, loop, another function), so it must not decide a typeof
(`language_typeof_runtime`).
At run time a class object (shape key 0 is the interned `__classKind`) is
`"function"`, not `"object"` (`language_module_default_classes`).

### Raw-lane operands without staging (2026-09-28)

For raw-word equality and inequality against a proven zero right operand,
`emitRawBranchUnless` evaluates the left side once and branches directly on
its register. The destination already had conditional branch reach. Other
zero tests keep the long jump by default. This rule does not apply to
tagged values, JS truthiness, or ordering comparisons. The generated GC
slot loop is covered by `raw-zero-branch.test.ts` on all three targets.

In a `"use raw"` function a binary whose right operand is *simple* skips the
push/var-reg staging above: the left side is evaluated, the right side is
evaluated into the next temp, and the operation writes over the left temp; the
two temps are released LIFO. *Simple* (`isRawSimple`) means a leaf — integer or
boolean literal, a slot-backed identifier, or an immutable module integer — or
left-deep arithmetic (`+ - * & | ^ << >> >>>`) with a leaf on the right: its
evaluation takes at most two temps, released LIFO, with no call, stack, var reg
or division, so a register held across it is never recycled, even in ARMv7's
pool of four. Anything else keeps the staged path, byte-identical to before.
`div`/`mod` always stage: x86_64 divides through `%rax`/`%rdx` and the pool hands
out `%rax`. A constant shift below the word width, and a multiply by a power of
two, use the immediate form (register and immediate shifts agree only below the
width: ARMv7 register shifts do not wrap). The same rule lets `mem.read*/write*`
add a simple offset without parking the base in a frame slot, and store a
simple value without parking the address.

A raw comparison used as the condition of `for`, `while` or `if` compares and
branches when false (`emitRawBranchUnless`: `cmp` + `b.<inverse>` to the loop end or
the else label) instead of materializing a flag and testing it; signedness keeps
the `rawCompareSigned` rule below. A top-level `decl` with an integer literal,
emitted in the raw lane, whose name is declared once and never assigned,
incremented or reused as a loop variable anywhere in the program, is read as an
immediate (`rawConstantBySlot`); shadowing locals resolve to other slots.
Gates: `check-rsa-sign-ct.ts` and `check-native-x25519.ts` (Node/RFC oracles),
`check-rsa-sign-ct-asm.ts`, `check-rsa-private-bitlength.ts`,
`check-native-abi-raw-*.ts`, and the self-hosted GC through the matrix.

Memory copy/fill intrinsics stage each raw operand in a frame slot before
evaluating the next operand. Nested calls and register reuse must not clobber
an earlier pointer. Load ABI argument registers only after all three evaluations.
`mem_nested_operands` checks single evaluation, order and bytes on both 64-bit
backends. The operation adds three scratch words and no heap allocations.

Integer marshaling respects declared width and signedness. `u32` must never use
the signed ToInt32 result as a native register value. LP64 `usize/isize` convert
finite safe Numbers with truncation toward zero and validate native returns
before boxing; unsigned input also rejects negative values. Runtime failure for
an unsafe Number is SIGABRT, rather than silent precision loss. Preserve the
native return register before constructing a pointer Value: on x86_64 a temporary
can alias `rax`. `integer-width.test.ts` and the real `ioctl` socket canary cover
both seams. Full-width foreign integers retain their separate opaque Value kind.

### Loops: for-of, do-while continue and helpers requested at the call (2026-10-01)

`forOf` over an array (anything that is not a native map/set iterator) is an
indexed loop over the current contents, built as an IR `for` with the
statement's label, so break/continue have targets. `continue` in a `do-while`
jumps to the condition test, never to the body start. A runtime helper that
the emitter itself may need for nodes it builds during emission (`ntsc_get_index`
for `items[i]`) is requested where the call is emitted
(`runtimeCapabilities.dynamic.indexRead`), not only by the pre-scan of the IR:
helpers are emitted after the program. `language_labeled_jumps` covers O0 and O2.

### Call info: `this`, rest and run-time argument lists (2026-10-01)

A function with `bindsThis` or `restIndex` reads a call-info block (`this`,
argument count) whose address arrives in `x8` / `%r10` / `s15` (see
`documentation/reference/ABI_SYMBOLS.md`). `emitPreparedTsCall` builds it when
given a `CallInfo`: reserve the block before the outgoing stack arguments, fill
it, store the arguments, bind the register last (after every temp is released),
call, release. Pass it at every closure call when `ctx.callInfoUsed`, and at a
direct call when `ctx.functionReadsCallInfo(name)`; `argc` is the number of
arguments written, not the padded count. `emitFunction` stashes the block right
after `enterFrame`, before the parameter copy can reuse the register.

A method call's receiver is saved to a frame slot before `emitMethodCallEnvironment`
consumes it; `fn.call(t, ...)` (`explicitThis`) evaluates `t` after the callee
and before the arguments. The rest prologue is IR built by the emitter
(`restParameterPrologue`): saved register arguments, then
`__ntsc_call_stack_arg(i)` for the stack ones, up to `__ntsc_call_argc()`.
`spreadArgs` calls always take the closure path and end in `ntsc_apply_call`.

The O2 scalar replacement treats a receiver or an explicit `this` as an escape:
the object reaches the callee as `this`.

`inferVarType` types `a + b` as a number only when both sides are numeric
(number, fractional, boolean, null); an operand of unknown type makes it
unknown, since it may be a string at run time (`obj.label + 1 + "x"`).

### String concatenation operands (2026-09-28)

A var register is safe only for strictly nested lifetimes: ARMv7 has three, and
allocating a fourth spills the OLDEST owner and hands its register out, restoring
it when the new owner is released. The old concatenation held both operands, the
left string and the conversion result in var registers at once, so the right
conversion's result landed on the right operand and `obj.s += "x"` stored
`"[unknown]"`. Values that must survive the conversions' runtime calls wait on
the machine stack instead (`emitStringConcatValues`, `emitTemplateLiteral`,
`emitStrcatFromStack`), and `emitToStringReg`/`emitBooleanToString` load their
literals straight into the result register (`emitStaticStringInto`): a pool temp
for a literal could be the input itself once the caller's operands fill the pool
(seen on x86_64). `string_concat_operands` runs on ARM64, x86_64 and the ARMv7
device matrix.

### C ABI entry words and return tail (2026-09-28)

Outside the raw lane, the C/JNI entry wrapper boxes an integer word with
`boxWordValue` (`i32` signed, `usize`/numeric pointer unsigned): a tagged int
holds 29 bits on ARMv7, so a word past 2^28 becomes a Number instead of losing
its top bits. On 64-bit targets it is the same shift-and-tag. A `usize`/pointer
return of an `abi.c` export converts back through `emitForeignPointerToRaw`,
which copies the Value into a var reg before any temp; the old opaque tail
returned the tagged bits, and on x86_64 (return register = pool temp) its temps
overwrote `%rax` first. The remaining return tail (boolean, number, jlong,
opaque, string, void) reads the Value from one var reg and needs one flag and
one scratch temp, with constants written straight into the return register:
eleven live temps outnumbered the pool (9 on ARM64, 4 on x86_64/ARMv7) and a
later test landed on `zero`, returning `false` as 1. The FFI `bool` marshal
reuses its `zero` temp for TRUE instead of a fifth temp that, on x86_64, was the
argument's own register. `abi_c_word_params` covers all of it on ARM64 and x86_64.

### Direct stdout syscall operands

On x86_64, copy a count held in `rax` to the syscall length argument before
writing the syscall number into `rax`. Native ABI address/pthread canaries assert
exact output on both Darwin architectures; an exit code and a valid prefix are
insufficient evidence when the output also contains garbage bytes.

### Receiver proof and IEEE signed zero

Never infer an array from a property spelling. `.length` reads a heap header only
when the receiver has an array proof; unknown/class receivers use their property
contract. An AST member following a Call must not supply the layout of its callee.
`class_member_call_chain` covers both cases natively at O2 on ARM64/x64.

Number literals, from_f64, normalization and unary minus must preserve -0.
Math.floor is a generic IEEE operation, including NaN/infinities. Nonzero tagged
integer negation retains the inline lane; zero uses static negative zero without
allocation. Boxed values call number_neg rather than computing 0 - x.
`number_math_floor` runs with integer fast paths enabled and disabled.

Array literal construction follows the same frame ownership rule as object
literals. Keep the array in one frame slot across nested element evaluation,
reload for each store, and return it only after the last element. No var register
may retain the receiver across arbitrary allocations. The planner counts that
word; `class_array_nested_initializers` runs on ARM64/x64 at O2.

Generic fallback property/index reads must save live caller-saved registers and
capture the return before restoring them. Array/fixed-field fast paths remain
inline. `class_property_operand_liveness` compares an object length with a live
left operand and exercises computed reads on ARM64/x64.

Number remainder retains the dividend sign for a zero result. Coercion and
console formatting use distinct Value -> String entrypoints: -0 stringifies as
"0", direct console shows -0. Even the direct TemplateLiteral print optimization
must request string coercion: a single-template `console.*` call prints the
template's string, every span through ToString (an object's toString/valueOf,
KNOWN_ISSUES §206), never through the console's own value output. Do not erase the Number sign to repair consumers
that incorrectly assume every integral Number is a tagged integer.

String slice parameters typed Number may be boxed, even when integral (-0).
Stage the three operands once; preserve the tagged fast path and use target-word
numeric conversion for boxed bounded positions. Never shift a Number pointer
as if it were an integer tag. ToIntegerOrInfinity belongs to the public TS slice
API before relative clamping; it does not erase the sign of Number elsewhere.

### Runtime property helper reachability

The pre-lowering capability manifest over-approximates member access (for
example `Math.floor` in a primitive runtime). Emit the paired property
read/write helpers only when a fallback property read or write actually emits
a call. Keep manifest capabilities for other heap/runtime decisions. A typed
String fixture checks that unused helpers are absent; dynamic property and
array-write fixtures check that live fallbacks still link and preserve values.
This adds one compile-time flag, with no runtime cost on typed paths.

### Added properties, function values and frame alignment (2026-10-02)

`ntsc_set_property` hands a key the shape lacks to `ntsc_object_add_key_runtime`
(objects and errors only, when that runtime was woven) and stores through the
returned index; `ntsc_get_property`/`ntsc_set_property` read and write an index
at or past the header's slot count in the external values at `shape - word`.
Both paths use arg-regs and frame slots only, like the inline cache.

An array write at or past the length grows the array to index + 1 as in
JavaScript (KNOWN_ISSUES §207): a new buffer of max(index + 1, 2 * capacity)
slots when the capacity is short, the holes filled with undefined, as
`emitNativeArrayPush` grows; arg-regs and frame slots -32/-40 only. An index of
2^28 or more stays a no-op (dense arrays only).

A top-level function used as a value reads its one object from a BSS cell
(`__ntsc_fnval_*`), built on first use: `f === f`.

`enterFrame` rounds locals to 16 bytes on arm64/x86_64 (AAPCS64/SysV); an odd
multiple of 8 left the stack misaligned for the next callee.

### Computed keys of unknown type and number text (2026-10-02)

A computed member key whose type `inferVarType` cannot tell (an element of a
`string[]`, a union parameter) is dispatched at run time on the Value's kind:
a heap String passes its bytes to `ntsc_get_property`/`ntsc_set_property`; an
integer or a double goes to `ntsc_get_index` (read) or the integer guard
(write). Before, the read took the index path and the write passed the string
object itself as `char*` (the key became the kind byte `0x05`). Scratch is in
argument registers only.

`emitNumberToString` calls `ntsc_number_format_runtime` (when woven: every
executable) for doubles and for tagged integers with |n| >= 10^15, whose
"%.15g" text is not JavaScript's; smaller integers keep the core conversion.
`emitToStringReg` prints the NaN and infinity immediates (they printed
`[unknown]`). `a ** b` is lowered to `__ntsc_math_pow` of the globals runtime
(the emitter's `pow` handled only literal exponents up to 8 and emitted an add
otherwise).

### Objects in string conversions and unbound class methods (2026-10-02)

When `ntsc_value_to_string_runtime` was woven (features/globals/runtime/
value-text.ts), `emitToStringReg` sends objects, arrays, errors and functions
(statically inferred or found at run time) to it: ToPrimitive by valueOf/
toString. A call of a class method VALUE without a receiver (`m()`, `m.call(t)`,
`m.apply(t, xs)`) binds it first (`emitBindUnboundClassMethod`) to the explicit
`this`, or undefined, as `obj.m()` binds its receiver. The binding check is
emitted only when the compilation has class methods (`__class_method_*` among
`ctx.functionNames`): without classes a function value is never an unbound
method, and asm-minimal programs (canonical fixtures) must not grow a property
read in every closure call.

### Class methods: once per class, `super` from the method's home (2026-10-02)

`emitClassObjectAlloc` creates the own methods' closures once (`__prototype`)
and builds `__methods`, the table every instance copies (base keys first, in
`collectMethodKeys` order; the slot index of `__methods` is
`8 + staticKeys.length`, after `__super`). `emitConstructClassInstance` copies
that table slot by slot and binds the constructors held by the class objects
(`__class`, then `__extends` per level); it must not emit a method or
constructor closure again (each `new` used to recreate every closure and bind a
per-level super view: ~21 KB per `net.Socket`, now ~4.8 KB; and the closures
captured the `new` site's environment, not the class's).

For a call with a receiver, keep the selected function in one frame slot and
the invocation environment in another before evaluating arguments. A class
method needs the heap environment because closures created during the call
may retain it. It does not need a new Function object. For a regular function
property, save its original environment. Test the function kind before
allocating the flag temporaries to avoid aliasing on small register pools.
Both the normal and spread paths use this saved environment. Non-functions
still trap after evaluating arguments.

A ClassMethod function object has a third slot, `CLASS_METHOD_HOME_SLOT`: the
base's `__methods` (instance method) or base class object (static method).
`emitMethodCallEnvironment` and `emitBindUnboundClassMethod` bind `super` from that
slot, never from the receiver: with `C extends B extends A`, B's method called
on a C instance used to get C's super (`"B>B>A"`). A `super.m()` call reads the
calling method's `this` into a frame slot before any temp is live (the read may
call the runtime; see "Runtime allocation results and saved temporaries").

### Property writes and wrapped var registers; `module.Class` bases (2026-10-02)

Var registers wrap around when a statement over-subscribes them (x86_64 has
five; leaked var regs make it common). `emitPropertyWrite` pins the value,
evaluates the object into a new var reg and pops the value back: that var reg
must never be the value's (a wrapped one was, and `obj[key] = []` stored into
the array). `getClassLiteralForNode` also resolves a base written as
`object.Class` when `object` is a known object literal (a module's default
object), so `class A extends http.Agent` inherits.

### Classes stored in environment records (2026-10-02)

A class captured by a closure lives in its environment record (`_env`, `_env_local_N`, `__env_block_N`), so `new` reads it as `record.k`.
- `rememberEnvironmentPropertyHint` (runtime-core.ts) keeps the record's shape hint in step with what is stored. After `record.k = <class>`, the hint holds the class literal; another value stored over it clears that again.
- `getClassLiteralForNode` resolves `record.k` and `_env.outer.k` through those hints. `new` then gets the instance layout and constructor, as for a local class.
- Without this, the call went to the generic path: the class object is not a function, so the result was a non-function trap (KNOWN_ISSUES §98).

### Truthiness flags and `&&`/`||` temps (2026-10-02)

An over-subscribed temp pool hands out a register still in use, and the one most likely handed out is the value's own. So `emitTruthyFlag` never writes the flag into the value register: when the pool returns it, the flag takes a var register (`flagRegisterBesides`).

`&&`/`||` keep their temps in LIFO order:
- the flag goes back right after the jump;
- the result reuses the left value's temp when it is a pool register (`asm.isTempPoolReg`).

Before, x86_64's four temps ran out in `!(a && b && Math.floor(x) === y)`, and the branch flag overwrote the value it tested (KNOWN_ISSUES §99).

### A named function expression's own record (2026-10-02)

`Closure.selfSlot` (`function f() { ... f ... }`): the environment is the function's own record `{ "0": undefined, outer }`. After `emitFunctionAlloc`, the emitter reads that record back from the closure's slot 1, so it does not rely on the environment register surviving the allocation call. It then stores the closure into the record's slot 0. One record per evaluation, so each closure sees itself (KNOWN_ISSUES §116).

### ARMv7 PIC symbol address range

All canonical ARMv7 symbol-address loads use a nearby 32-bit PC-relative offset
literal, an ADD with the ARM PC bias of eight bytes, and a branch past the
literal. The destination is the only modified register; flags and stack remain
unchanged. Same-section addresses beyond 64 KiB in either direction and
cross-section R_ARM_REL32 relocation are checked by `armv7-address.test.ts`.
Do not reintroduce MOVW/MOVT PREL symbol expressions: clang rejects their range
in larger modules. The new sequence uses three instructions plus one word
(16 bytes versus 12), one literal read and one branch, without allocation or
helper calls. This changes address materialization only; Number helper ADR
sequences and call ABI are separate contracts. ARMv7 numeric String slice is
also compiled and assembled as the integration canary.

### Hint de `_env` é de outro escopo (2026-12-11)

O hint de forma de `_env` é instalado a partir do escopo que CRIOU o registro (um parâmetro capturado começa como `Identifier <param>`) e lido
na closure. `inferVarType` (caso `MemberAccess` sobre `_env`) só segue valores que significam o mesmo em qualquer escopo
(`isScopeIndependentHintValue`: literais, objetos, arrays, closures); um `Identifier` ali nunca se resolve no escopo do leitor (resolveria
para função, `const` ou classe de topo homônimos: `[function]`, número-para-texto sobre ponteiro). `getClassLiteralForNode` tem a mesma
guarda para `_env.k`. KNOWN_ISSUES §245; nota `hint-reevaluated-in-other-scope`.

### Lane de double: elementos de array tipado, `number[]` e `mem.*F64/F32` (2026-12-12)

- `number-lane.ts` tem três folhas além de `leaf`: `typed` (`__ntsc_typed_get_f64/_f32`: endereço por `__ntsc_typed_element_address`, `ldr d0`/`movsd`, NaN se o endereço é 0), `slot` (o mesmo endereço guardado num slot do frame, para `a[i] op= v`: o valor antigo é lido ANTES do operando) e `memread` (`mem.readF64/F32` via `ctx.emitMemAddress`). Leitura de elemento conta como uma operação e como evidência de fração.
- Igualdade (`== === != !==`) NUNCA aceita como operando direto uma leitura que pode ser `undefined` (`typed`, ou `leaf` com `maybeUndefined` de `MemberAccess.numberElement`): `undefined === undefined` é `true`, NaN não.
- Escrita (`tryEmitTypedElementWrite`) só quando `ctx.discardedExpr === node` (o valor da atribuição é descartado: `statements-core.ts`, `program.ts`, update de `for`); o endereço fica num slot do frame (1 slot; o orçamento de `frame-planner.ts` já conta args+1 por `Call`), o novo valor é avaliado em d0 e `emitElementStoreFromSlot` grava, pulando se o endereço é 0. O deslocamento de `mem.*` na lane tem de caber em -256..255 (o backend pede temporário do pool fora disso: armadilha do §306).
- `ctx.discardedExpr` é identidade de nó: quem emite a raiz da instrução o liga e desliga em volta de `emitExpr`; nenhum outro código deve escrevê-lo.

### Elemento de array tipado inteiro em linha (`typed-element.ts`, 2026-12-27)

- A guarda é de execução e não guarda forma: objeto `HeapKind.Object` com pelo menos os campos de `__ntsc_TypedArray`, `__ntsc_kind` igual a `TYPED_KIND_BASE + tipo` (manter igual aos `__NTSC_TYPED_*` do runtime), índice inteiro menor que `length` sem sinal, `__ntsc_address` inteiro. As posições dos campos são as de `TYPED_ARRAY_FIELDS`: mudou a ordem da classe, mude a lista.
- Entre calcular o endereço e acessar nada é chamado: tudo em `arg(0..4)`. Os operandos vão para slots quando índice ou valor não são nome nem literal (`frame-planner.ts` conta os slots por `typedElement`).
- O caminho lento é a própria chamada do lowering, emitida ao lado, com os operandos já avaliados. Canário: `typed-element.test.ts`.

## Convenção FP interna (`f64-abi.ts`, `NTSC_F64_ABI`)
- Só funções PRIVADAS (`ctx.functionSymbol(n) !== n`) cujas referências são todas chamadas diretas com a aridade exata (mundo fechado). Closures, métodos, async, generators, `try`, rest, `this`, parâmetro padrão, `arguments` e função usada como valor ficam em `Value`.
- Parâmetros `number` em d{k}/xmm{k} (até 6), retorno em d0/xmm0; o planejador (`planF64Abi`) reescreve o corpo: leitura do parâmetro vira `__ntsc_f64_slot(id)`, que só a lane (`number-lane.ts`, folhas `f64slot`/`fcall`/`select`) entende; em contexto `Value` ela re-boxa (`emitBoxD0`) — por isso um parâmetro só é FP se TODOS os usos são de lane (R3: leitura em Value alocaria uma caixa por leitura).
- Chamador: argumentos FP avaliados em d0 e empilhados (`f64Push`, 16 B), carregados em d{k} antes de `reserveOutgoingStackArgs`, área liberada após a chamada; nada fica vivo em registrador FP através de `bl` (spill). Slots FP ficam a ±255 do frame (`ldur/stur` sem temporário do backend).
- `NTSC_F64_ABI=0` desliga (asm byte-idêntico ao anterior); `NTSC_F64_SELECT=0` tira `c ? a : b` da lane; `NTSC_F64_LOCALS=0` desliga os locais crus. ARMv7 (palavra de 32 bits) nunca usa.
- **Escrita de floats em memória nativa.** Em chamadas diretas de `mem.writeF32` e `mem.writeF64` com três argumentos, só o valor pode consumir um slot FP. O endereço e o deslocamento continuam em Value. O deslocamento dinâmico é incorporado ao endereço antes do valor. Um literal fora de −256 a 255 mantém o caminho comum. A expressão usa precisão dupla até a escrita final, que estreita para F32 apenas quando solicitado. Ver `f64-abi.test.ts` e `f64-abi-cost.test.ts`.
- **Locais crus:** `const/let` sem closure/`try`/`await` na função, nome único por declaração (`uniquifyLocals`), todo valor atribuído provadamente `number`, toda leitura em papel de lane (um uso em Value tira o local da convenção: cada leitura reboxaria), escrita só como statement (`=`, `+=`, `-=`, `*=`, `/=`; `++` não), com evidência de fração. O slot fica logo após os parâmetros no frame (`__f64_local_k`).
- **Prova de tipo:** `IRMemberAccess/IRLoadField.numberField` (checker: tipo exatamente `number`) faz `inferVarType` devolver `number`; sem isso `a.w + b.w` ia ao helper genérico de `+` (1 caixa por soma fracionária).
- **Lane sem evidência de fração:** a árvore com ≥ 2 operações entra na lane mesmo sem fração estática (`NTSC_F64_EVIDENCE=1` volta ao comportamento anterior).
- **Orçamento de slots ordenado (`NTSC_F64_RANKED_SLOTS=0` volta ao tudo-ou-nada):** quando os locais candidatos passam de `MAX_FRAME_SLOTS_FOR_RAW` (28 slots, +-255 B do frame), `refine()` mantém os de maior peso (definição = declaração/atribuição de valor calculado, 16x; leitura 1x; cada laço 8x, até 3 níveis) em vez de zerar a função. O corte só acontece depois da análise convergir (os `bad` caem primeiro). Sem evidência de fração nos locais por padrão (`NTSC_F64_LOCAL_EVIDENCE=1` a exige de novo): o limiar antigo só existia por causa do precipício.
- **Local do checker como operando numérico:** `decl.numberTyped` (prova do checker) conta como operando `number` para o planejador mesmo fora do slot cru (`+` e comparação com ele são lane; um local derivado dele pode ser cru).
- **Comparação na lane e na convenção (`NTSC_F64_CMP=0` desliga):** `__ntsc_number_lt/le/gt/ge_native`, `__ntsc_value_strict_eq/ne_native` e as funções-wrapper que só os repassam (`F64WrapperOp` ganhou `lt|le|gt|ge|eq|ne`) são operação de comparação: com os DOIS lados provados numéricos viram raiz `compare` (`fcmp`/`ucomisd`, semântica IEEE: NaN falso exceto `ne`; -0 == 0) e deixam de marcar o parâmetro/local como `value-read`. O gancho de `expr.ts` (`case "Call"`) tenta a lane para todo wrapper (não só comparação): o operando cru (`__ntsc_f64_slot`) de uma chamada a wrapper aritmético não é mais boxado antes do helper. `eq/ne` nunca aceitam leitura que pode ser `undefined` (igual ao operador).
- **`| 0`, `^ 0`, `>> 0`, `>>> 0` como sumidouro ToInt32/ToUint32 (`NTSC_F64_INT32=0` desliga):** nó `toInt` do plano (`int32SinkOf`); só com operando que é OPERAÇÃO da lane (folha simples fica no caminho inteiro inline do Value). `emitToInt32`: |x| < 2^63 -> `fcvtzs`/`cvttsd2si` (op nova `f64ToInt64` em `ts-native-asm`) e os 32 bits baixos; fora da faixa e NaN -> redução exata `x - floor(x * 2^-32) * 2^32` em FP (sem chamada), +-Infinity/NaN valem 0. O resultado volta como double inteiro (cabe em local cru). NÃO usa `ntsc_value_to_i32_runtime`: esse helper satura em 2^63 (arm64 devolve -1, x86_64 devolve 0 para 1e19) — o caminho de Value `x | 0` com |x| >= 2^63 continua errado (KNOWN_ISSUES §317).
- Diagnóstico: `NTSC_F64_ABI_DEBUG=1` imprime `F64WHY <função> <local> <motivo>` para cada local/parâmetro recusado e `F64BUDGET <função> keep=N candidates=M dropped=...` quando o orçamento corta locais.

### Truthiness of comparison results

In the boxed Value lane, `emitTruthyFlag` compares an already emitted boolean
with `VALUE_TRUE` in a separate register. The proof follows comparison
operators and logical negation. For `&&` and `||`, both operands must prove
boolean results because either operand can be returned. The proof stops
at eight nested logical nodes to bound repeated traversal during emission.
Mixed results and unknown producers keep generic truthiness, including the
checks for zero, negative zero, NaN and empty strings. Type annotations alone
do not prove a Value tag. The raw lane retains its zero test. See
`boolean-branch.test.ts` and the `language_negated_logical_chain` fixtures.

### Collection string hashes

`emitNativeStringHashBytes` reads the byte length and data address once.
The unsigned byte loop cannot call or allocate while it holds the raw pointer.
The recurrence uses machine words and masks to 30 bits once, since all
higher bits remain irrelevant through shifts and addition. Box the result
with `boxWordValue` because 30 bits may exceed an ARMv7 immediate.
Map and Set retain their own mixing and equality checks. See
`collection-hash.test.ts` and the `native_string_hash_bytes` fixture.

### Prefixo denso de cópia em O2

`array-copy-loop.ts` antecipa um prefixo de `while (i < end) { dst.push(src[i] ?? fallback); i += 1; }` quando o IR já prova o acesso a array e o push nativo. O índice e os arrays ocupam slots locais distintos. O limite é um slot FP ou um inteiro local verificado. A comparação continua em f64, inclusive com limites fracionários. O caminho exige palavras de 64 bits, lane FP, representação Value e observador de desempenho desligado.

Na entrada, conferir índice inteiro não negativo, referências de array e ausência de alias. O prefixo só escreve dentro da capacidade livre e não aloca, invoca callbacks ou atravessa uma coleta. A primeira leitura fora da faixa, entrada nullish ou falta de capacidade publica tamanho e índice e devolve o controle ao laço original, que decide o valor padrão ou o crescimento. A saída normal também reavalia a condição pura. Manter a liberação dos registradores em ordem inversa em todos os caminhos. O canário `array-copy-loop.test.ts` cobre ARM64 e x86-64, inclusive cópia com alias, limites locais, índice diferente e 28 combinações de início e fim comparadas com o laço TypeScript, atravessando o fim da origem e o crescimento do destino.

### Numeric lane (`numeric/`)

A function made only of numbers, booleans, module variables of those types, raw memory (`mem.read*`/`mem.write*`), byte reads
of strings and arrays of strings, `Math` functions with one instruction, and calls to other functions of the lane runs without
Values: integers in general registers, doubles in float registers, no tags and no frame slots unless registers run out.
The benefit is for any numeric program. It never changes what a program prints.

Files, in order of use: `tree.ts` (typed tree of a body) ← `build.ts` (IR → tree, throws `Refusal`), `range.ts` (interval
arithmetic) and `analysis.ts` (which locals are integers, to a fixed point over the call graph), `code.ts` (tree → instructions
on virtual registers), `registers.ts` (coalescing, liveness, linear scan), `arm64.ts` and `x86_64.ts` (instructions → text),
`boundary.ts` and `x86_64-boundary.ts` (entries and publication), `plan.ts` (who is in the lane). `machine.ts` is the interface
of a processor: its registers and those three kinds of text. Nothing else knows which processor it is.

Contracts:

- **Whole or not at all.** A function with one node the lane does not know stays in the general path. `NTSC_NUM_LANE_STATS=1`
  prints the functions of the lane and the reason for each refusal.
- **Three symbols.** `__ntsc_num_<name>` is the raw body. The usual symbol of the function becomes the entry: it checks that each
  argument has the representation the analysis assumed, calls the body and boxes the result. Any other argument goes to the
  general version, `<symbol>__value`. A function that only the lane calls has the raw body alone.
- **No general version for the machine functions of the runtime.** A function `__ntsc_*` whose parameters all have a type of `native:ffi`
  (`usize`, `i32`…, or `f64` for a double; not `ptr`, which may be an object) is called only with numbers: `machineParams` in the IR, `machineOnly` in
  `plan.ts`. When an entry gets an integer kept as a double in the heap, `__ntsc_num__words` (one for the program, `emitWords`) makes every such argument
  a word and runs the entry again; anything else ends the program. The general version stays where an address may be wider than an entry accepts
  (`hasWideAddresses`: Android marks the high byte, and Linux on arm64 uses 48 bits), and in a function that reads a published variable, alone or through one it calls.
  Declare the types in every new function of the runtime that works on addresses and counts: it is a third to four fifths of its code.
- **An integer is proved, not declared.** `number` is a double. A local is an integer register only when its range is integral,
  within ±2^53 and never −0. Parameters used as addresses, indices or bit operands are assumed to be integers within ±2^47 and
  checked at the entry; the general version covers the rest.
  A parameter kept as a double takes a word only when the double holds it exactly. The type says `number` for an address too, and
  Android marks the high byte of its own: such a word goes to the general version, or it would come out with other low bits.
  A function whose every return is an integer counts as an integer at its calls, so a module variable that starts with a reservation made
  through a function is as good an address as one made on the spot (`returnsInteger` in `plan.ts`).
- **Module variables.** The Value slot stays the truth for the general path. A `const` or `let` the lane reads has a raw copy, `_ntsc_num_raw_<name>`,
  written by `__ntsc_num_publish_<name>` after its declaration. Until every copy is published, `_ntsc_num_ready` sends entries
  to the general version, so a call that comes before the declaration keeps its behaviour. A thread makes again only the declarations that it reads:
  its start counts the others at once (`__ntsc_num_absent`, `ThreadInitStatement.counted`), or none of its functions would ever use the lane.
- **Addresses of C that no number holds.** `ptr` is `number` for the checker, and an object when the address has more than 61 bits. `foreign-values.ts`
  says where one may be. A variable that gets one by names alone is an opaque `value`. One that could only get it after it was put where no name follows
  it (a list, a call of a parameter) is `guarded`: still a number, but the entry of each function that reads it, alone or through what it calls in the
  lane, looks at the word in the slot and takes the general version when it is an address. Without this, one such call anywhere in the program takes
  every function that reads a variable written from a parameter out of the lane. A function that calls outside what may write an address in a variable
  it reads is refused; if that call cannot be seen by name, the read itself finds the address (`checked` of `unbox`) and ends the program with the
  message of the general version for a sum: never a number made of the bytes of an object.
- **Collector.** The collector is conservative and does not move. A string or array the lane holds is in a register or in the
  stack as its Value, never only as an interior pointer. The lane does not allocate.
- **Calls out.** A function outside the lane does not take its callers out of it: the lane boxes the arguments and calls the general version
  (`outside` in `tree.ts`). A value it does not understand crosses as it is, an opaque `value`, and is only passed on, stored or returned.
  A throw from outside passes through, and what the lane holds is on the stack for the collector.
- **The runtime too.** The functions `__ntsc_*` of the TypeScript runtime join the lane like any other. The emitter calls some of them by
  name, from assembly that is not in the IR, so all of them keep the entry, and those with a parameter that is not a machine number the general version.
  `copyNative` and `fillNative` are ranges of memory (`memcpy`, `memset`), `wordBytesNative` is 8, and what a C function declared `integer`, `f32` or
  `f64` returns is a number. In a runtime function declare the parameters `usize` (no general version) and the return `number` (the type the lane reads).
  An `ntsc_*` name or an `@abi("value")` function is never a member: keep it a thin wrapper around a `__ntsc_*` body.
- **Refused on purpose.** String literals, objects, closures, exceptions, `await`, and `%` whose operands are not proved integers.

- **x86-64.** The lane uses the System V convention on every system, Windows included; a call of the C library goes through `Symbols.host`, which
  changes the convention there. No floating-point register survives a call, so a double that lives through one waits in the frame. An
  entry changes nothing but rax, r11 and xmm15 before the last check: r10 may hold the call info of the general version.

It runs on arm64 and x86-64 when the level is not O0. `NTSC_NUM_LANE=0` turns it off, `=1` forces it. The performance
observer turns it off. `numeric-lane.test.ts` compares the output with and without it and on both processors (the other one through Rosetta), including a run under collector stress.

Two assumptions are not checked at run time: one activation of a loop adds to an accumulator fewer than 2^47 times, and
a word read by `mem.readUsize` keeps its low 61 bits, as in the general path.

### `x++` and `x--` on a name

They are the subtraction `x - (-1)` and `x - 1`: never a concatenation, and valid for fractions. A postfix statement whose value nobody
reads is emitted as a prefix. The raw lane keeps its machine addition.

### Static type inference visits each operand once

`inferVarType` and `inferNodeType` recurse on both sides of a binary node. Asking twice for the same side doubles the work at every level of
a chain of additions: a sum of 25 terms took more than a minute to compile. Keep each operand in a constant.

### Conditions (`conditions.ts`)

A condition that only decides where to go never becomes a boolean. `if`, loops, `?:`, `!`, `&&` and `||` jump as soon as the answer is
known; a comparison with a constant is one compare of words; `typeof x === "..."` looks at the tag and the heap kind. `===` tries the words
first, then the cases where equal values have different words (boxed numbers, strings by content), and never converts to a number.
Contract: whoever needs the boolean as a value calls the usual expression path. Fixtures `language_conditions_every_value` and
`language_strict_equality_kinds` compare every kind of value with Node.

### Places that read or write a name (`reservePropertySite`)

Each place of the program that reads or writes a constant name owns two words: the shape it saw first and the offset of the property there.
A hit is a compare and a load, without a call. A miss calls `ntsc_get_property_at` / `ntsc_set_property_at`, which answer from the table of
known names and teach the place once: a place that sees many shapes keeps the first. When the table has no answer, the full search runs and
an empty place learns from it at once: two names of a hot path that share a place in the table would put each other out for ever. An
object's own descriptor is taught only by the table (KNOWN_ISSUES §497). The words hold no references, so they live in a section
that the collector does not scan. `NTSC_GETPROP_IC=0` turns it off.

### Members whose environment is the receiver (`receiver-members.ts`)

A bound class member gets a record `{ this, super, outer }` for each call. A member that takes only `this` from it needs none: the receiver goes
in place of the record, and the function object says so with `FunctionHeapFlags.ReceiverEnvironment`. Whoever binds a call must ask
(`ntsc_method_environment`, or the flags in place); passing a record to such a member is wrong. A closure inside the member that keeps `this`
puts it back in the record form.

### Order of `object[key] = value` (`write-order.ts`)

JavaScript evaluates the object, the key and then the value; the writer wants the value first. `orderShows` says when the difference can be
seen (one part runs code that changes what another reads). Only then are the parts staged in frame slots, which `frame-planner.ts` reserves with
the same question (`assignmentActs`): a change in one needs the change in the other.
