# native:crypto

Two surfaces in one module:

- the **hardware kernels** of the `crypto` singleton (below), with no runtime;
- **Node's API** (`createHash`, `createHmac`, `randomBytes`, `randomUUID`,
  `randomInt`, `timingSafeEqual`, `getHashes`, `getFips`, `constants`, and the
  default export), whose TS runtime `runtime/index.ts` is woven only when a
  source imports one of those names, the default or the namespace
  (`manifest.nativeCrypto.nodeApi`). Importing just `{ crypto }` weaves nothing.
  `scryptSync` (`runtime/scrypt.ts`, `nativeCrypto.scrypt`) and the default
  object (`runtime/default.ts`, `nativeCrypto.defaultObject`), which refers to
  every name, are entries of their own, so named imports carry neither.

## Node API

| name | contract |
| --- | --- |
| `createHash(alg)` | `md5`, `sha1`, `sha256`, `sha384`, `sha512`, any case, with `RSA-` / `SHA-` spellings; another name throws `Error("Digest method not supported")` (no code, as Node) |
| `Hash#update(data, enc?)` / `digest(enc?)` / `copy()` | string (utf8 or `enc`) or Uint8Array; after `digest()` both throw `ERR_CRYPTO_HASH_FINALIZED`; an unknown output encoding gives the Buffer. Input of any size, in pieces or not, is read where it is: a hash keeps its state and less than one block |
| `createHmac(alg, key)` | RFC 2104 over the same digests; unknown name throws `TypeError ERR_CRYPTO_INVALID_DIGEST`; a second `digest()` gives `""` |
| `randomBytes(n[, cb])` | the TLS core's kernel random; `n` outside `[0, 2^31-1]` throws `ERR_OUT_OF_RANGE`; with `cb` the bytes arrive after the current turn |
| `randomUUID()` / `randomInt([min,] max[, cb])` | RFC 9562 v4; uniform integer by rejection over 48 bits |
| `scryptSync(password, salt, keylen[, options])` | RFC 7914 with Node's defaults (N 16384, r 8, p 1, maxmem 32 MB), names (`N`/`cost`, `r`/`blockSize`, `p`/`parallelization`; both throw) and errors, the byte where the memory limit refuses included. Uses 128·r·(N+2) bytes outside the heap (16 MB with the defaults), erased and given back in each call. Blocks the thread: 45 ms on an M1, against 33 ms in Node |
| `timingSafeEqual(a, b)` | reads every byte; different lengths throw `RangeError ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH` |

SHA-256 and the random source are the TLS core's (`tls/runtime/core`), not a
copy; the incremental digest of every algorithm is `runtime/digests.ts`, over the
MD5, SHA-1 and SHA-384/512 compression of `runtime/digest-raw.ts` (raw words). `constants` is
generated from Node's table by `scripts/generate/gen-crypto-constants.mjs`. Fixture:
`fixtures/checks/native-crypto/node_api_hash_hmac.ts` and `hash_large_input.ts` (checked against Node).
Also `createCipheriv`/`createDecipheriv` (aes-128-gcm, 12-byte IV) and `publicEncrypt` (OAEP-SHA1, PKCS#1 v1.5, no padding) over the TLS core's GCM and RSA public operation (`runtime/cipher.ts`), and `X509Certificate` (`runtime/x509.ts`, shared with native:tls).
`createSign`/`createVerify` (`runtime/sign.ts`) do RSA PKCS#1 v1.5 with SHA-256 only (RS256): the private operation is the TLS server's constant-time one, the
key is PEM (PKCS#8 or PKCS#1, 2048–4096 bits), and `verify` takes a certificate, `PUBLIC KEY` or `RSA PUBLIC KEY`, not a private key. Fixture: `sign_verify_rs256.ts`.
`scryptSync` runs in `runtime/scrypt-raw.ts` (raw words) over the TLS core's SHA-256. Fixture: `scrypt_sync.ts`.
Not yet: asynchronous `scrypt` (it needs a thread), `pbkdf2`, other ciphers, privateDecrypt, other signature digests, PSS and ECDSA in sign/verify, exportable key objects, webcrypto.

## Kernels

Hardware kernels for the symmetric primitives of TLS 1.3 (AES-128, GHASH and
SHA-256). Calls on the imported `crypto` singleton (which may be renamed in the
import) are rewritten to flat intrinsics, and each intrinsic lowers to a call
into a local assembly helper that the backend emits only when the program uses
one. There is no C and no runtime module for them.

| method | contract |
| --- | --- |
| `hasAes()` | the CPU implements AES rounds **and** a 64×64 carry-less multiply (GCM needs both) |
| `hasSha256()` | the CPU implements the SHA-256 rounds |
| `aes128ExpandKey(key, schedule)` | 16-byte key → 176-byte FIPS-197 schedule (11 round keys, standard byte order) |
| `aes128EncryptBlock(schedule, input, output)` | one 16-byte block; `input` and `output` may alias |
| `aes128Ctr(schedule, counter, data, length)` | CTR over `length` bytes **in place**; `counter[12..16]` is a big-endian 32-bit counter incremented per block (partial last block included, wrapping mod 2^32) and written back; bytes 0..11 are left untouched |
| `ghash(h, acc, data, length)` | NIST SP 800-38D GHASH: `acc ← (acc ⊕ Xᵢ)·H` for each 16-byte block, the final partial block zero-padded; `h` is `E(K, 0¹²⁸)` |
| `sha256Blocks(state, data, blocks)` | FIPS 180-4 compression of `blocks` 64-byte blocks; `state` holds the eight words big-endian, i.e. the digest byte order |

No kernel takes more than four arguments, so every call fits the argument
registers of every target (AAPCS32 has four). All pointers are raw and unchecked, like `native:mem`: the caller owns bounds
and lifetime. Calling a kernel while its `has*` is false is undefined; the
helper traps. The kernels never allocate and never branch on key or data
values (only on the public lengths); the partial-block scratch they use on the
stack is zeroed before return.

| target | AES / GHASH | SHA-256 | detection |
| --- | --- | --- | --- |
| arm64 Darwin | `aese`/`aesmc`, `pmull` | `sha256h`/`sha256h2`/`sha256su0`/`sha256su1` | always present (every Apple arm64 CPU) |
| arm64 Linux/Android | same | same | `getauxval(AT_HWCAP)`: `AES`+`PMULL`, `SHA2` |
| x86_64 | AES-NI, `pclmulqdq` (+SSSE3/SSE4.1) | not implemented: `hasSha256()` is false | `cpuid` leaf 1 |
| armv7 | not implemented: `hasAes()` is false | not implemented | constant false |

GHASH works on the bit-reflected field element (`rbit` per byte on arm64, a
nibble-table `pshufb` on x86_64) so that bit *i* of the 128-bit lane is the
coefficient of x^i, multiplies with four carry-less products and reduces by
x^128 = x^7 + x^2 + x + 1 with three more.
