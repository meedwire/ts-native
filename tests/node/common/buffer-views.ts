// Node's common.getArrayBufferViews and common.getBufferSources
// (test/common/index.js, v22.22.2) in a module of their own: they construct
// every TypedArray kind (BigInt64Array included) and DataView, and index.ts is
// compiled into every ported test. port.ts rewrites `common.getArrayBufferViews(...)`
// and `common.getBufferSources(...)` to named imports of this module.
import "native:string";

/** A view constructor over (buffer, byteOffset, length); DataView has no BYTES_PER_ELEMENT. */
interface ViewConstructor {
  new (buffer: ArrayBuffer, byteOffset: number, length: number): ArrayBufferView;
  readonly BYTES_PER_ELEMENT?: number;
}

export function getArrayBufferViews(buf: ArrayBufferView): ArrayBufferView[] {
  const { buffer, byteOffset, byteLength } = buf;

  const out: ArrayBufferView[] = [];

  const arrayBufferViews: ViewConstructor[] = [
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
    Float32Array,
    Float64Array,
    BigInt64Array,
    BigUint64Array,
    DataView,
  ];

  for (const type of arrayBufferViews) {
    const { BYTES_PER_ELEMENT = 1 } = type;
    if (byteLength % BYTES_PER_ELEMENT === 0) {
      out.push(new type(buffer as ArrayBuffer, byteOffset, byteLength / BYTES_PER_ELEMENT));
    }
  }
  return out;
}

/** `new Uint8Array(buf)` copies buf element by element, as in Node (a typed array is array-like). */
export function getBufferSources(buf: ArrayBufferView & ArrayLike<number>): (ArrayBufferView | ArrayBuffer)[] {
  return [...getArrayBufferViews(buf), new Uint8Array(buf).buffer];
}
