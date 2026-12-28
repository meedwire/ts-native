/**
 * MD5, SHA-1, SHA-256, SHA-384 and SHA-512 for native:crypto's Hash and Hmac:
 * one incremental digest over the compression functions of digest-raw.ts and the
 * SHA-256 of the TLS core. Whole blocks are read where the input already is, so
 * an update of any size copies less than one block, and a digest keeps the same
 * few bytes whatever it has read. Checked against Node's createHash around every
 * edge of the block and of the length field.
 */
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { SHA_INITIAL_STATE, compressSha256, fromHex } from "../../tls/runtime/core/tls/crypto";
import { Bytes } from "../../tls/runtime/core/bytes";
import { __ntsc_string_data_address_native, __ntsc_string_from_bytes_native } from "native:ts";
import { md5BlocksRaw, sha1BlocksRaw, sha512BlocksRaw } from "./digest-raw";

export type __ntsc_crypto_DigestName = "md5" | "sha1" | "sha256" | "sha384" | "sha512";

const __ntsc_crypto_compress = foreign.indirect<(state: ptr, data: ptr, blocks: i32, context: ptr) => void>();

/** The constants (and the schedule) of each function, made by the first digest that asks for them. */
let __ntsc_crypto_md5_context: Bytes | null = null;
let __ntsc_crypto_sha1_context: Bytes | null = null;
let __ntsc_crypto_sha512_context: Bytes | null = null;

/** Big-endian constants as native words at the start of `size` bytes; `last` is the last byte's place in a word. */
function __ntsc_crypto_words(hex: string, last: number, size: number): Bytes {
  const from = fromHex(hex);
  const out = new Bytes(size);
  for (let i = 0; i < from.length; i++) mem.writeU8(out.data, i ^ last, from.at(i));
  from.close();
  return out;
}

function __ntsc_crypto_context(name: __ntsc_crypto_DigestName): Bytes {
  if (name === "md5") return __ntsc_crypto_md5_context ??= __ntsc_crypto_words(__ntsc_crypto_MD5_T, 3, 256);
  if (name === "sha1") return __ntsc_crypto_sha1_context ??= new Bytes(320);
  return __ntsc_crypto_sha512_context ??= __ntsc_crypto_words(__ntsc_crypto_SHA512_K, 7, 1280);
}

/** The state comes first in a digest's memory; the partial block, after it. */
const __NTSC_DIGEST_STATE = 64;

export class __ntsc_crypto_Digest {
  readonly name: __ntsc_crypto_DigestName;
  /** Bytes of the digest, and of a block. */
  readonly size: number;
  readonly blockSize: number;
  /** The heap's: a digest that nobody finishes is collected with it. */
  private readonly memory: string;
  private readonly state: number;
  /** Found here, so that nothing is allocated while an input is read by its address. */
  private readonly context: number;
  private used: number;
  private total: number;

  constructor(name: __ntsc_crypto_DigestName) {
    this.name = name;
    this.size = name === "md5" ? 16 : name === "sha1" ? 20 : name === "sha256" ? 32 : name === "sha384" ? 48 : 64;
    this.blockSize = this.size > 32 ? 128 : 64;
    this.memory = __ntsc_string_from_bytes_native(0, __NTSC_DIGEST_STATE + this.blockSize);
    this.state = __ntsc_string_data_address_native(this.memory);
    this.used = 0;
    this.total = 0;
    this.context = name === "sha256" ? 0 : __ntsc_crypto_context(name).data;
    if (name === "sha256") mem.copy(this.state, SHA_INITIAL_STATE.data, 32);
    else {
      const initial = fromHex(name === "md5" ? __ntsc_crypto_MD5_IV : name === "sha1" ? __ntsc_crypto_SHA1_IV :
        name === "sha384" ? __ntsc_crypto_SHA384_IV : __ntsc_crypto_SHA512_IV);
      mem.copy(this.state, initial.data, initial.length);
      initial.close();
    }
  }

  private compress(data: number, blocks: number): void {
    const name = this.name;
    if (name === "sha256") return compressSha256(this.state, data, blocks);
    if (name === "md5") __ntsc_crypto_compress(foreign.addressOf(md5BlocksRaw), this.state, data, blocks, this.context);
    else if (name === "sha1") __ntsc_crypto_compress(foreign.addressOf(sha1BlocksRaw), this.state, data, blocks, this.context);
    else __ntsc_crypto_compress(foreign.addressOf(sha512BlocksRaw), this.state, data, blocks, this.context);
  }

  /** `length` bytes at `address`, which stay the caller's. */
  update(address: number, length: number): void {
    const block = this.state + __NTSC_DIGEST_STATE, size = this.blockSize;
    let at = address, left = length;
    this.total += length;
    if (this.used > 0) {
      const take = Math.min(size - this.used, left);
      mem.copy(block + this.used, at, take);
      this.used += take;
      if (this.used < size) return;
      this.compress(block, 1);
      at += take;
      left -= take;
    }
    const whole = Math.floor(left / size);
    if (whole > 0) this.compress(at, whole);
    this.used = left - whole * size;
    if (this.used > 0) mem.copy(block, at + whole * size, this.used);
  }

  /** A byte string's bytes. */
  text(bytes: string): void {
    if (bytes.byteLength > 0) this.update(__ntsc_string_data_address_native(bytes), bytes.byteLength);
  }

  /** The digest as a byte string, once: the state and the last bytes read are erased. */
  digest(): string {
    const block = this.state + __NTSC_DIGEST_STATE, size = this.blockSize;
    let end = this.used + 1;
    mem.writeU8(block, this.used, 128);
    // The length takes 8 bytes of a 64-byte block and 16 of a 128-byte one.
    if (end > size - size / 8) {
      mem.fill(block + end, 0, size - end);
      this.compress(block, 1);
      end = 0;
    }
    mem.fill(block + end, 0, size - end);
    // In bits: only MD5 writes the lowest byte first.
    let bytes = this.total * 8;
    for (let i = 0; i < 7; i++) {
      mem.writeU8(block, this.name === "md5" ? size - 8 + i : size - 1 - i, bytes % 256);
      bytes = Math.floor(bytes / 256);
    }
    this.compress(block, 1);
    const out: string = __ntsc_string_from_bytes_native(this.state, this.size);
    mem.fill(this.state, 0, __NTSC_DIGEST_STATE + size);
    return out;
  }

  /** A digest in the same state (Hash#copy). */
  copy(): __ntsc_crypto_Digest {
    const twin = new __ntsc_crypto_Digest(this.name);
    mem.copy(twin.state, this.state, __NTSC_DIGEST_STATE + this.used);
    twin.used = this.used;
    twin.total = this.total;
    return twin;
  }
}

/** The digest of one byte string. */
export function __ntsc_crypto_digest_of(name: __ntsc_crypto_DigestName, bytes: string): string {
  const digest = new __ntsc_crypto_Digest(name);
  digest.text(bytes);
  return digest.digest();
}

const __ntsc_crypto_MD5_IV = "0123456789abcdeffedcba9876543210";
const __ntsc_crypto_SHA1_IV = "67452301efcdab8998badcfe10325476c3d2e1f0";
const __ntsc_crypto_SHA384_IV =
  "cbbb9d5dc1059ed8629a292a367cd5079159015a3070dd17152fecd8f70e593967332667ffc00b318eb44a8768581511db0c2e0d64f98fa747b5481dbefa4fa4";
const __ntsc_crypto_SHA512_IV =
  "6a09e667f3bcc908bb67ae8584caa73b3c6ef372fe94f82ba54ff53a5f1d36f1510e527fade682d19b05688c2b3e6c1f1f83d9abfb41bd6b5be0cd19137e2179";
/** RFC 1321's T[i] = floor(2^32 * |sin(i + 1)|). */
const __ntsc_crypto_MD5_T =
  "d76aa478e8c7b756242070dbc1bdceeef57c0faf4787c62aa8304613fd469501698098d88b44f7afffff5bb1895cd7be6b901122fd987193a679438e49b40821" +
  "f61e2562c040b340265e5a51e9b6c7aad62f105d02441453d8a1e681e7d3fbc821e1cde6c33707d6f4d50d87455a14eda9e3e905fcefa3f8676f02d98d2a4c8a" +
  "fffa39428771f6816d9d6122fde5380ca4beea444bdecfa9f6bb4b60bebfbc70289b7ec6eaa127fad4ef308504881d05d9d4d039e6db99e51fa27cf8c4ac5665" +
  "f4292244432aff97ab9423a7fc93a039655b59c38f0ccc92ffeff47d85845dd16fa87e4ffe2ce6e0a30143144e0811a1f7537e82bd3af2352ad7d2bbeb86d391";
const __ntsc_crypto_SHA512_K =
  "428a2f98d728ae227137449123ef65cdb5c0fbcfec4d3b2fe9b5dba58189dbbc3956c25bf348b53859f111f1b605d019923f82a4af194f9bab1c5ed5da6d8118" +
  "d807aa98a303024212835b0145706fbe243185be4ee4b28c550c7dc3d5ffb4e272be5d74f27b896f80deb1fe3b1696b19bdc06a725c71235c19bf174cf692694" +
  "e49b69c19ef14ad2efbe4786384f25e30fc19dc68b8cd5b5240ca1cc77ac9c652de92c6f592b02754a7484aa6ea6e4835cb0a9dcbd41fbd476f988da831153b5" +
  "983e5152ee66dfaba831c66d2db43210b00327c898fb213fbf597fc7beef0ee4c6e00bf33da88fc2d5a79147930aa72506ca6351e003826f142929670a0e6e70" +
  "27b70a8546d22ffc2e1b21385c26c9264d2c6dfc5ac42aed53380d139d95b3df650a73548baf63de766a0abb3c77b2a881c2c92e47edaee692722c851482353b" +
  "a2bfe8a14cf10364a81a664bbc423001c24b8b70d0f89791c76c51a30654be30d192e819d6ef5218d69906245565a910f40e35855771202a106aa07032bbd1b8" +
  "19a4c116b8d2d0c81e376c085141ab532748774cdf8eeb9934b0bcb5e19b48a8391c0cb3c5c95a634ed8aa4ae3418acb5b9cca4f7763e373682e6ff3d6b2b8a3" +
  "748f82ee5defb2fc78a5636f43172f6084c87814a1f0ab728cc702081a6439ec90befffa23631e28a4506cebde82bde9bef9a3f7b2c67915c67178f2e372532b" +
  "ca273eceea26619cd186b8c721c0c207eada7dd6cde0eb1ef57d4f7fee6ed17806f067aa72176fba0a637dc5a2c898a6113f9804bef90dae1b710b35131c471b" +
  "28db77f523047d8432caab7b40c724933c9ebe0a15c9bebc431d67c49c100d4c4cc5d4becb3e42b6597f299cfc657e2a5fcb6fab3ad6faec6c44198c4a475817";
