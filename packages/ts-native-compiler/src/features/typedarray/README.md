# Typed arrays (standard library globals)

`ArrayBuffer`, `Int8Array`, `Uint8Array`, `Uint8ClampedArray`, `Int16Array`,
`Uint16Array`, `Int32Array`, `Uint32Array`, `Float32Array`, `Float64Array` and
`DataView`, as a TypeScript runtime compiled in (`runtime/index.ts`) and woven
only when a source of the program or of another runtime names one of them.

- Storage: the memory of a byte string the buffer holds (`__ntsc_memory`), freed with it by the collector; views share their buffer,
  so native code may use the address only while a view or the buffer is alive.
- Lowering (`parser/lower.ts`): the globals become the runtime classes
  (`__ntsc_Uint8Array`...); `a[i]`, `a[i] = v`, `a[i] op= v` and `a[i]++` on a
  value whose static type is a typed array (or extends one, as Node's `Buffer`)
  become `__ntsc_typed_get/set/update/incdec` calls, with the element type's
  conversion (ToUint8, ToInt16, clamping, f32 rounding); `for...of` iterates
  `values()`. Integer elements are read and written in place by
  `llvm/emitter/typed-element.ts`, which relies on the order of the fields of
  `__ntsc_TypedArray` and on the values of the kind constants.

Not yet: BigInt64Array/BigUint64Array, resizable and shared buffers, iterator
objects (`entries`/`keys`/`values` return arrays), element access through a
value whose static type is not a typed array (`any`, `ArrayLike<number>`).

Contract: `feature.contract.json`.
