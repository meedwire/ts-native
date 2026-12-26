/**
 * ntsc string extensions (UTF-8 byte lane). Runtime strings are stored as
 * UTF-8 bytes; these members expose that byte view. Compiled by ntsc via the
 * native:string lowering; under bun/node they require the harness shim
 * (scripts/dev/bun-engine-preload.ts) that polyfills them with Buffer.
 * A file of its own because the runtimes of the compiler see these members and not the rest of index.d.ts.
 */
interface String {
  /** UTF-8 byte length of the string (>= .length; equal for pure-ASCII). */
  readonly byteLength: number;
  /** i-th UTF-8 byte (0-255), bounds-checked against byteLength; out-of-range returns NaN. */
  byteAt(index: number): number;
  /** slice() counting UTF-8 bytes: what native code wants for text used as raw bytes. A cut inside a character leaves loose bytes. */
  byteSlice(start?: number, end?: number): string;
  /** indexOf() in UTF-8 bytes: the byte where `search` starts, or -1. */
  byteIndexOf(search: string, position?: number): number;
  /** lastIndexOf() in UTF-8 bytes. */
  byteLastIndexOf(search: string, position?: number): number;
}
