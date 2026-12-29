# native:buffer

Node's `Buffer` (`runtime/index.ts`): a subclass of `Uint8Array` (the typed
array runtime of `features/typedarray`, woven with it), with Node's statics
(`alloc`, `allocUnsafe`, `from`, `concat`, `compare`, `byteLength`,
`isBuffer`, `isEncoding`), encodings (utf8 with U+FFFD replacement, latin1/
binary, ascii, hex, base64, base64url, utf16le/ucs2), `toString`, `write`,
`fill`, `indexOf`/`lastIndexOf`/`includes`, `copy`, `equals`, `compare`,
`slice` (a view, as in Node), `swap16/32/64`, `toJSON`, and the integer and
float reads/writes with Node's `ERR_OUT_OF_RANGE`/`ERR_BUFFER_OUT_OF_BOUNDS`;
plus `constants`.

Each of the other names has its own file (`PIECES` in `index.ts`), woven only when a source imports it, without `Buffer` when it does not need it:
`atob`/`btoa` (`base64.ts`), `isUtf8`/`isAscii` (`check.ts`), `transcode` (`transcode.ts`) and `Blob`/`File` (`blob.ts`: the classes of
features/web, which takes an import of them as a use of the global). `address.ts` and `utf8.ts` are what those files share.

Strings are UTF-8 bytes (the ts-native contract): utf8 encoding copies a
string's bytes (`__ntsc_string_data_address_native`) and decoding builds the
string from memory (`__ntsc_string_from_bytes_native`).

Not yet: BigInt reads/writes, `resolveObjectURL`, `<Buffer ...>` printing in console.log (`util.inspect` has it).

Contract: `feature.contract.json`.
