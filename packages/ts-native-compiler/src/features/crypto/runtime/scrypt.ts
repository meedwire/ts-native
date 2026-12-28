/**
 * scryptSync (RFC 7914) with Node's defaults, checks and messages. The derivation
 * runs on memory of its own, outside the heap: the table (128 * r * (N + 2) bytes,
 * 16 MB with the defaults) is taken, erased and given back in each call. PBKDF2 is
 * the one-iteration case scrypt needs, over the TLS core's SHA-256.
 */
import { foreign, type i32, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
import { SHA_INITIAL_STATE, compressSha256 } from "../../tls/runtime/core/tls/crypto";
import { scryptRomixRaw } from "./scrypt-raw";
import { __ntsc_buffer_Buffer, __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { __ntsc_errors_invalid_arg_type, __ntsc_errors_out_of_range, __ntsc_errors_with_code } from "native:errors";
import { __ntsc_json_plain_get_property_api, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native } from "native:ts";

const __ntsc_scrypt_libc = foreign.lib("c");
const __ntsc_scrypt_malloc = __ntsc_scrypt_libc.fn<(length: usize) => ptr>("malloc");
const __ntsc_scrypt_free = __ntsc_scrypt_libc.fn<(address: ptr) => void>("free");
const __ntsc_scrypt_romix = foreign.indirect<(block: ptr, table: ptr, cost: usize, blocks: i32) => void>();
const __ntsc_scrypt_romix_address = foreign.addressOf(scryptRomixRaw);

const __NTSC_SCRYPT_COST = 16384;
const __NTSC_SCRYPT_BLOCK_SIZE = 8;
const __NTSC_SCRYPT_PARALLELIZATION = 1;
const __NTSC_SCRYPT_MAX_MEMORY = 33554432;
const __NTSC_SCRYPT_UINT32 = 4294967295;

// The scratch of the hash: two message blocks, then four 32-byte states.
const __NTSC_SCRYPT_INNER = 128;
const __NTSC_SCRYPT_OUTER = 160;
const __NTSC_SCRYPT_SALTED = 192;
const __NTSC_SCRYPT_STATE = 224;
const __NTSC_SCRYPT_SCRATCH = 256;

/** Memory outside the heap, erased before it is given back. */
class __ntsc_scrypt_Memory {
  address: number;
  size: number;
  constructor(size: number) {
    this.address = mem.addr(__ntsc_scrypt_malloc(size));
    this.size = size;
    if (this.address === 0) throw new Error("Deriving bits failed");
  }
  close(): void {
    mem.fill(this.address, 0, this.size);
    __ntsc_scrypt_free(this.address);
  }
}

function __ntsc_scrypt_write32(address: number, word: number): void {
  mem.writeU8(address, 0, Math.floor(word / 16777216));
  mem.writeU8(address, 1, Math.floor(word / 65536) % 256);
  mem.writeU8(address, 2, Math.floor(word / 256) % 256);
  mem.writeU8(address, 3, word % 256);
}

/** Closes a SHA-256: `rest` bytes already at the start of `scratch`, `total` bytes in all, into `state`. */
function __ntsc_scrypt_finish(scratch: number, state: number, rest: number, total: number): void {
  const end = rest < 56 ? 64 : 128;
  mem.fill(scratch + rest, 0, end - rest);
  mem.writeU8(scratch, rest, 128);
  __ntsc_scrypt_write32(scratch + end - 8, Math.floor(total / 536870912));
  __ntsc_scrypt_write32(scratch + end - 4, (total % 536870912) * 8);
  compressSha256(state, scratch, end / 64);
}

/** HMAC-SHA-256 keyed once: `scratch` keeps the states after the inner and the outer pad. */
function __ntsc_scrypt_key(scratch: number, key: number, length: number): void {
  const state = scratch + __NTSC_SCRYPT_STATE;
  let used = length;
  if (length > 64) {
    const whole = Math.floor(length / 64);
    mem.copy(state, SHA_INITIAL_STATE.data, 32);
    compressSha256(state, key, whole);
    mem.copy(scratch, key + whole * 64, length % 64);
    __ntsc_scrypt_finish(scratch, state, length % 64, length);
    mem.copy(scratch, state, 32);
    used = 32;
  } else {
    mem.copy(scratch, key, length);
  }
  mem.fill(scratch + used, 0, 64 - used);
  for (let i = 0; i < 64; i++) mem.writeU8(scratch, i, mem.readU8(scratch, i) ^ 0x36);
  mem.copy(scratch + __NTSC_SCRYPT_INNER, SHA_INITIAL_STATE.data, 32);
  compressSha256(scratch + __NTSC_SCRYPT_INNER, scratch, 1);
  for (let i = 0; i < 64; i++) mem.writeU8(scratch, i, mem.readU8(scratch, i) ^ 0x6a);
  mem.copy(scratch + __NTSC_SCRYPT_OUTER, SHA_INITIAL_STATE.data, 32);
  compressSha256(scratch + __NTSC_SCRYPT_OUTER, scratch, 1);
}

/** PBKDF2-HMAC-SHA-256 with one iteration: `length` bytes at `output` from the keyed states and the salt. */
function __ntsc_scrypt_expand(scratch: number, salt: number, saltLength: number, output: number, length: number): void {
  const state = scratch + __NTSC_SCRYPT_STATE;
  const salted = scratch + __NTSC_SCRYPT_SALTED;
  const whole = Math.floor(saltLength / 64);
  const rest = saltLength % 64;
  mem.copy(salted, scratch + __NTSC_SCRYPT_INNER, 32);
  if (whole > 0) compressSha256(salted, salt, whole);
  let done = 0;
  for (let index = 1; done < length; index++) {
    mem.copy(state, salted, 32);
    mem.copy(scratch, salt + whole * 64, rest);
    __ntsc_scrypt_write32(scratch + rest, index);
    __ntsc_scrypt_finish(scratch, state, rest + 4, 64 + saltLength + 4);
    mem.copy(scratch, state, 32);
    mem.copy(state, scratch + __NTSC_SCRYPT_OUTER, 32);
    __ntsc_scrypt_finish(scratch, state, 32, 96);
    const take = length - done < 32 ? length - done : 32;
    mem.copy(output + done, state, take);
    done += take;
  }
}

/** The derivation, with parameters already checked. */
function __ntsc_scrypt_derive(password: string, salt: string, length: number, cost: number, blockSize: number, parallelization: number): string {
  const size = 128 * blockSize;
  const blocksLength = size * parallelization;
  // Password, salt, scratch and output together: none of them stays behind.
  const inputs = password.byteLength + salt.byteLength;
  const work = new __ntsc_scrypt_Memory(__NTSC_SCRYPT_SCRATCH + inputs + blocksLength + length);
  try {
    const scratch = work.address;
    const secret = scratch + __NTSC_SCRYPT_SCRATCH;
    const saltAt = secret + password.byteLength;
    const blocks = secret + inputs;
    const output = blocks + blocksLength;
    if (password.byteLength > 0) mem.copy(secret, __ntsc_string_data_address_native(password), password.byteLength);
    if (salt.byteLength > 0) mem.copy(saltAt, __ntsc_string_data_address_native(salt), salt.byteLength);
    __ntsc_scrypt_key(scratch, secret, password.byteLength);
    __ntsc_scrypt_expand(scratch, saltAt, salt.byteLength, blocks, blocksLength);
    const table = new __ntsc_scrypt_Memory(size * (cost + 2));
    try {
      for (let i = 0; i < parallelization; i++) {
        __ntsc_scrypt_romix(__ntsc_scrypt_romix_address, blocks + i * size, table.address, cost, 2 * blockSize);
      }
    } finally { table.close(); }
    __ntsc_scrypt_expand(scratch, blocks, blocksLength, output, length);
    return length > 0 ? __ntsc_string_from_bytes_native(output, length) : "";
  } finally { work.close(); }
}

function __ntsc_scrypt_input(value: unknown, name: string): string {
  if (typeof value === "string") return __ntsc_buffer_encode_byte_string(value, undefined);
  if (value instanceof Uint8Array) return __ntsc_buffer_byte_string(value);
  throw __ntsc_errors_invalid_arg_type(name, "of type string or an instance of ArrayBuffer, Buffer, TypedArray, or DataView", value);
}

function __ntsc_scrypt_integer(value: unknown, name: string, maximum: number): number {
  if (typeof value !== "number") throw __ntsc_errors_invalid_arg_type(name, "of type number", value);
  if (Math.floor(value) !== value || value === Infinity || value === -Infinity) throw __ntsc_errors_out_of_range(name, "an integer", value);
  if (value < 0 || value > maximum) throw __ntsc_errors_out_of_range(name, ">= 0 && <= " + maximum, value);
  return value;
}

/** A parameter under its short or its long name, never both; absent or 0 is the default. */
function __ntsc_scrypt_option(options: object, short: string, long: string, fallback: number): number {
  const first = __ntsc_json_plain_get_property_api<unknown>(options, short);
  const second = __ntsc_json_plain_get_property_api<unknown>(options, long);
  let value = first === undefined ? 0 : __ntsc_scrypt_integer(first, short, __NTSC_SCRYPT_UINT32);
  if (second !== undefined) {
    if (first !== undefined) throw __ntsc_errors_with_code(new Error("Invalid scrypt parameter"), "ERR_CRYPTO_SCRYPT_INVALID_PARAMETER");
    value = __ntsc_scrypt_integer(second, long, __NTSC_SCRYPT_UINT32);
  }
  return value === 0 ? fallback : value;
}

/** OpenSSL's checks (EVP_PBE_scrypt), with the two messages Node gives them. */
function __ntsc_scrypt_check(cost: number, blockSize: number, parallelization: number, maxmem: number): void {
  const message = "Invalid scrypt params";
  let power = cost;
  while (power > 1 && power % 2 === 0) power = power / 2;
  if (cost < 2 || power !== 1) throw __ntsc_errors_with_code(new RangeError(message), "ERR_CRYPTO_INVALID_SCRYPT_PARAMS");
  const needed = 128 * blockSize * parallelization + 128 * blockSize * (cost + 2);
  if (parallelization > Math.floor(1073741823 / blockSize) || (blockSize < 2 && cost >= 65536) || needed > maxmem) {
    throw __ntsc_errors_with_code(new RangeError(message + ": error:030000AC:digital envelope routines::memory limit exceeded"),
      "ERR_CRYPTO_INVALID_SCRYPT_PARAMS");
  }
}

export function __ntsc_crypto_scryptSync(password: unknown, salt: unknown, keylen: unknown, options?: unknown): __ntsc_buffer_Buffer {
  const passwordBytes = __ntsc_scrypt_input(password, "password");
  const saltBytes = __ntsc_scrypt_input(salt, "salt");
  const length = __ntsc_scrypt_integer(keylen, "keylen", 2147483647);
  let cost = __NTSC_SCRYPT_COST;
  let blockSize = __NTSC_SCRYPT_BLOCK_SIZE;
  let parallelization = __NTSC_SCRYPT_PARALLELIZATION;
  let maxmem = __NTSC_SCRYPT_MAX_MEMORY;
  if (typeof options === "object" && options !== null) {
    cost = __ntsc_scrypt_option(options, "N", "cost", cost);
    blockSize = __ntsc_scrypt_option(options, "r", "blockSize", blockSize);
    parallelization = __ntsc_scrypt_option(options, "p", "parallelization", parallelization);
    const limit = __ntsc_json_plain_get_property_api<unknown>(options, "maxmem");
    const memory = limit === undefined ? 0 : __ntsc_scrypt_integer(limit, "maxmem", 9007199254740991);
    if (memory !== 0) maxmem = memory;
  }
  __ntsc_scrypt_check(cost, blockSize, parallelization, maxmem);
  return __ntsc_buffer_from_byte_string(__ntsc_scrypt_derive(passwordBytes, saltBytes, length, cost, blockSize, parallelization));
}

export { __ntsc_crypto_scryptSync as scryptSync };
