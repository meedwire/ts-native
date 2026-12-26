# native:buffer

Node's `Buffer` (`runtime/index.ts`): a subclass of `Uint8Array` (the typed
array runtime of `features/typedarray`, woven with it), with Node's statics
(`alloc`, `allocUnsafe`, `from`, `concat`, `compare`, `byteLength`,
`isBuffer`, `isEncoding`), encodings (utf8 with U+FFFD replacement, latin1/
binary, ascii, hex, base64, base64url, utf16le/ucs2), `toString`, `write`,
`fill`, `indexOf`/`lastIndexOf`/`includes`, `copy`, `equals`, `compare`,
`slice` (a view, as in Node), `swap16/32/64`, `toJSON`, and the integer and
float reads/writes with Node's `ERR_OUT_OF_RANGE`/`ERR_BUFFER_OUT_OF_BOUNDS`;
plus `atob`, `btoa` and `constants`.

Strings are UTF-8 bytes (the ts-native contract): utf8 encoding copies a
string's bytes (`__ntsc_string_data_address_native`) and decoding builds the
string from memory (`__ntsc_string_from_bytes_native`).

Not yet: BigInt reads/writes, `Blob`, `File`, `transcode`, util.inspect's
`<Buffer ...>` printing in console.log.

Contract: `feature.contract.json`.
