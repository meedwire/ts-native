# native:u32

`U32` is a nominal TypeScript subtype of `number`. `u32.from` accepts only exact
integral values in the unsigned 32-bit range, mapping `-0` to `0`; `u32.to` returns the corresponding
ordinary number. `load8/load16/load` zero-extend 8/16/32-bit memory values to
`U32`; `store8/store16/store` write the low 8/16/32 bits. They use the same
inline, unsafe pointer access contract as `native:mem`; the caller owns bounds
and lifetime.

Arithmetic and bitwise operations wrap modulo 2^32. Shift counts use their low
five bits. Comparisons are unsigned. They lower to assembly on ARM64 and x86_64,
without calling the dynamic Number runtime or allocating a boxed Number.
Ordinary TypeScript `number` operators keep their existing semantics.
The intrinsic receiver must be the directly imported `u32` binding (which may
be renamed in the import). Assigning that receiver to another variable is not
supported and compilation fails with an unresolved identifier.
