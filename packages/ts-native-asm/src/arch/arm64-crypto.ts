/**
 * native:crypto kernels for AArch64: AES-128 (`aese`/`aesmc`), GHASH (`pmull`)
 * and SHA-256 (`sha256h`/`sha256h2`/`sha256su0`/`sha256su1`). Contracts live in
 * packages/ts-native-compiler/src/features/crypto/README.md.
 *
 * Leaf helpers: they touch only x0-x15 and the caller-saved v0-v7/v16-v31 (the
 * low halves of v8-v15 are callee-saved in AAPCS64), never allocate and branch
 * only on public lengths. Stack scratch for a partial block is zeroed before
 * return.
 */

export interface Arm64CryptoTarget {
  /** Target naming of a function symbol (`_name` on Mach-O). */
  symbol(name: string): string;
  /** adrp+add of a local data label into `reg`. */
  address(lines: string[], reg: string, label: string): void;
  /** Section for read-only binary data (never a C-string section). */
  constSection: string;
  /** Every Apple arm64 CPU has AES, PMULL and SHA-256. */
  darwin: boolean;
  elf: boolean;
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** Round keys k0..k10 live in v16..v26 while a CTR/encrypt helper runs. */
function loadRoundKeys(lines: string[], scheduleReg: string): void {
  lines.push(`ld1 {v16.16b, v17.16b, v18.16b, v19.16b}, [${scheduleReg}], #64`);
  lines.push(`ld1 {v20.16b, v21.16b, v22.16b, v23.16b}, [${scheduleReg}], #64`);
  lines.push(`ld1 {v24.16b, v25.16b, v26.16b}, [${scheduleReg}]`);
}

/** Ten AES-128 rounds on each state register, interleaved so the pipes stay busy. */
function aesRounds(lines: string[], states: readonly string[]): void {
  for (let round = 0; round < 9; round++) {
    for (const state of states) {
      lines.push(`aese ${state}.16b, v${16 + round}.16b`);
      lines.push(`aesmc ${state}.16b, ${state}.16b`);
    }
  }
  for (const state of states) lines.push(`aese ${state}.16b, v25.16b`);
  for (const state of states) lines.push(`eor ${state}.16b, ${state}.16b, v26.16b`);
}

/** Lane 3 of the counter block `v27` <- big-endian `w9`. */
function storeCounterLane(lines: string[]): void {
  lines.push("rev w10, w9");
  lines.push("mov v27.s[3], w10");
}

/**
 * v0 <- v0 · H in GF(2^128), both bit-reflected (bit i = coefficient of x^i).
 * Needs v29 = H, v28 = H with halves swapped, v30 = 0, v31 = 0x87 in both lanes.
 */
function ghashMultiply(lines: string[]): void {
  lines.push("pmull v1.1q, v0.1d, v29.1d"); // lo  = a0·b0
  lines.push("pmull2 v2.1q, v0.2d, v29.2d"); // hi  = a1·b1
  lines.push("pmull v3.1q, v0.1d, v28.1d"); // a0·b1
  lines.push("pmull2 v4.1q, v0.2d, v28.2d"); // a1·b0
  lines.push("eor v3.16b, v3.16b, v4.16b"); // mid
  lines.push("ext v4.16b, v30.16b, v3.16b, #8"); // mid << 64
  lines.push("eor v1.16b, v1.16b, v4.16b"); // L = low 128 bits of the product
  lines.push("ext v4.16b, v3.16b, v30.16b, #8"); // mid >> 64
  lines.push("eor v2.16b, v2.16b, v4.16b"); // U = high 128 bits
  // x^128 = x^7 + x^2 + x + 1 (0x87): L ^ U.l·r ^ (U.h·r << 64) ^ (U.h·r).h·r
  lines.push("pmull v3.1q, v2.1d, v31.1d");
  lines.push("pmull2 v4.1q, v2.2d, v31.2d");
  lines.push("eor v1.16b, v1.16b, v3.16b");
  lines.push("ext v3.16b, v30.16b, v4.16b, #8");
  lines.push("eor v1.16b, v1.16b, v3.16b");
  lines.push("pmull2 v3.1q, v4.2d, v31.2d");
  lines.push("eor v0.16b, v1.16b, v3.16b");
}

export function emitArm64CryptoHelpers(lines: string[], target: Arm64CryptoTarget): void {
  const sym = target.symbol;
  const kTable = "L_ntsc_crypto_sha256_k";
  lines.push(".text");
  // An ELF assembler defaults to plain armv8-a; Apple targets already include them.
  if (target.elf) lines.push(".arch_extension aes", ".arch_extension sha2");
  lines.push(".p2align 2");

  // ---- detection -------------------------------------------------------
  if (target.darwin) {
    lines.push(`${sym("ntsc_crypto_has_aes")}:`, "mov x0, #1", "ret");
    lines.push(`${sym("ntsc_crypto_has_sha256")}:`, "mov x0, #1", "ret");
  } else {
    // getauxval(AT_HWCAP = 16): HWCAP_AES = bit 3, HWCAP_PMULL = bit 4, HWCAP_SHA2 = bit 6.
    lines.push(`${sym("ntsc_crypto_has_aes")}:`);
    lines.push("stp x29, x30, [sp, #-16]!", "mov x29, sp", "mov x0, #16", `bl ${sym("getauxval")}`);
    lines.push("ubfx x0, x0, #3, #2", "cmp x0, #3", "cset x0, eq", "ldp x29, x30, [sp], #16", "ret");
    lines.push(`${sym("ntsc_crypto_has_sha256")}:`);
    lines.push("stp x29, x30, [sp, #-16]!", "mov x29, sp", "mov x0, #16", `bl ${sym("getauxval")}`);
    lines.push("ubfx x0, x0, #6, #1", "ldp x29, x30, [sp], #16", "ret");
  }

  // ---- aes128_expand_key(x0 key, x1 schedule) ----------------------------
  // SubWord through `aese` with a zero key: on four equal columns ShiftRows
  // is the identity, so the result is SubWord in every lane.
  lines.push(`${sym("ntsc_crypto_aes128_expand_key")}:`);
  lines.push("ld1 {v0.16b}, [x0]", "st1 {v0.16b}, [x1], #16", "movi v7.2d, #0");
  lines.push("ldp w2, w3, [x0]", "ldp w4, w5, [x0, #8]", "mov w6, #1", "mov x7, #10");
  lines.push(".L_ntsc_crypto_expand_round:");
  lines.push("ror w8, w5, #8", "dup v1.4s, w8", "aese v1.16b, v7.16b", "umov w8, v1.s[0]", "eor w8, w8, w6");
  lines.push("eor w2, w2, w8", "eor w3, w3, w2", "eor w4, w4, w3", "eor w5, w5, w4");
  lines.push("stp w2, w3, [x1]", "stp w4, w5, [x1, #8]", "add x1, x1, #16");
  // rcon <- xtime(rcon): public, so a select is enough.
  lines.push("lsl w6, w6, #1", "tst w6, #0x100", "mov w9, #0x11b", "csel w9, w9, wzr, ne", "eor w6, w6, w9");
  lines.push("subs x7, x7, #1", "b.ne .L_ntsc_crypto_expand_round");
  lines.push("movi v0.2d, #0", "movi v1.2d, #0", "mov w2, #0", "mov w3, #0", "mov w4, #0", "mov w5, #0", "mov w8, #0");
  lines.push("ret");

  // ---- aes128_encrypt(x0 schedule, x1 input, x2 output) ------------------
  lines.push(`${sym("ntsc_crypto_aes128_encrypt")}:`);
  loadRoundKeys(lines, "x0");
  lines.push("ld1 {v0.16b}, [x1]");
  aesRounds(lines, ["v0"]);
  lines.push("st1 {v0.16b}, [x2]", "ret");

  // ---- aes128_ctr(x0 schedule, x1 counter, x2 data, x3 length), in place
  lines.push(`${sym("ntsc_crypto_aes128_ctr")}:`);
  loadRoundKeys(lines, "x0");
  lines.push("ld1 {v27.16b}, [x1]", "ldr w9, [x1, #12]", "rev w9, w9");
  lines.push(".L_ntsc_crypto_ctr4:", "cmp x3, #64", "b.lo .L_ntsc_crypto_ctr1");
  lines.push("mov v0.16b, v27.16b");
  for (let lane = 1; lane < 4; lane++) {
    lines.push(`add w10, w9, #${lane}`, "rev w10, w10", `mov v${lane}.16b, v27.16b`, `mov v${lane}.s[3], w10`);
  }
  aesRounds(lines, ["v0", "v1", "v2", "v3"]);
  lines.push("ld1 {v4.16b, v5.16b, v6.16b, v7.16b}, [x2]");
  for (let lane = 0; lane < 4; lane++) lines.push(`eor v${4 + lane}.16b, v${4 + lane}.16b, v${lane}.16b`);
  lines.push("st1 {v4.16b, v5.16b, v6.16b, v7.16b}, [x2], #64");
  lines.push("add w9, w9, #4");
  storeCounterLane(lines);
  lines.push("sub x3, x3, #64", "b .L_ntsc_crypto_ctr4");
  lines.push(".L_ntsc_crypto_ctr1:", "cmp x3, #16", "b.lo .L_ntsc_crypto_ctr_tail");
  lines.push("mov v0.16b, v27.16b");
  aesRounds(lines, ["v0"]);
  lines.push("ld1 {v4.16b}, [x2]", "eor v4.16b, v4.16b, v0.16b", "st1 {v4.16b}, [x2], #16");
  lines.push("add w9, w9, #1");
  storeCounterLane(lines);
  lines.push("sub x3, x3, #16", "b .L_ntsc_crypto_ctr1");
  lines.push(".L_ntsc_crypto_ctr_tail:", "cbz x3, .L_ntsc_crypto_ctr_done");
  lines.push("mov v0.16b, v27.16b");
  aesRounds(lines, ["v0"]);
  lines.push("sub sp, sp, #16", "st1 {v0.16b}, [sp]", "mov x11, #0");
  lines.push(".L_ntsc_crypto_ctr_tail_byte:");
  lines.push("ldrb w12, [x2, x11]", "ldrb w13, [sp, x11]", "eor w12, w12, w13", "strb w12, [x2, x11]");
  lines.push("add x11, x11, #1", "cmp x11, x3", "b.lo .L_ntsc_crypto_ctr_tail_byte");
  lines.push("stp xzr, xzr, [sp]", "add sp, sp, #16", "add w9, w9, #1");
  storeCounterLane(lines);
  lines.push(".L_ntsc_crypto_ctr_done:", "st1 {v27.16b}, [x1]");
  lines.push("movi v0.2d, #0", "movi v4.2d, #0", "ret");

  // ---- ghash(x0 h, x1 acc, x2 data, x3 length) ---------------------------
  lines.push(`${sym("ntsc_crypto_ghash")}:`);
  lines.push("ld1 {v29.16b}, [x0]", "rbit v29.16b, v29.16b", "ext v28.16b, v29.16b, v29.16b, #8");
  lines.push("ld1 {v0.16b}, [x1]", "rbit v0.16b, v0.16b", "movi v30.2d, #0", "mov x9, #0x87", "dup v31.2d, x9");
  lines.push(".L_ntsc_crypto_ghash_block:", "cmp x3, #16", "b.lo .L_ntsc_crypto_ghash_tail");
  lines.push("ld1 {v6.16b}, [x2], #16", "rbit v6.16b, v6.16b", "eor v0.16b, v0.16b, v6.16b");
  ghashMultiply(lines);
  lines.push("sub x3, x3, #16", "b .L_ntsc_crypto_ghash_block");
  lines.push(".L_ntsc_crypto_ghash_tail:", "cbz x3, .L_ntsc_crypto_ghash_done");
  lines.push("sub sp, sp, #16", "stp xzr, xzr, [sp]", "mov x9, #0");
  lines.push(".L_ntsc_crypto_ghash_tail_byte:");
  lines.push("ldrb w10, [x2, x9]", "strb w10, [sp, x9]", "add x9, x9, #1", "cmp x9, x3", "b.lo .L_ntsc_crypto_ghash_tail_byte");
  lines.push("ld1 {v6.16b}, [sp]", "stp xzr, xzr, [sp]", "add sp, sp, #16");
  lines.push("rbit v6.16b, v6.16b", "eor v0.16b, v0.16b, v6.16b");
  ghashMultiply(lines);
  lines.push(".L_ntsc_crypto_ghash_done:", "rbit v0.16b, v0.16b", "st1 {v0.16b}, [x1]");
  lines.push("movi v29.2d, #0", "movi v28.2d, #0", "ret");

  // ---- sha256_blocks(x0 state, x1 data, x2 blocks) -----------------------
  lines.push(`${sym("ntsc_crypto_sha256_blocks")}:`);
  lines.push("cbz x2, .L_ntsc_crypto_sha256_done");
  lines.push("ld1 {v0.16b, v1.16b}, [x0]", "rev32 v0.16b, v0.16b", "rev32 v1.16b, v1.16b");
  lines.push(".L_ntsc_crypto_sha256_block:");
  target.address(lines, "x3", kTable);
  lines.push("ld1 {v4.16b, v5.16b, v6.16b, v7.16b}, [x1], #64");
  for (let word = 4; word < 8; word++) lines.push(`rev32 v${word}.16b, v${word}.16b`);
  lines.push("mov v20.16b, v0.16b", "mov v21.16b, v1.16b");
  for (let group = 0; group < 16; group++) {
    const w = (offset: number): string => `v${4 + ((group + offset) % 4)}.4s`;
    if (group >= 4) {
      lines.push(`sha256su0 ${w(0)}, ${w(1)}`);
      lines.push(`sha256su1 ${w(0)}, ${w(2)}, ${w(3)}`);
    }
    lines.push("ld1 {v17.4s}, [x3], #16", `add v16.4s, ${w(0)}, v17.4s`, "mov v2.16b, v0.16b");
    lines.push("sha256h q0, q1, v16.4s", "sha256h2 q1, q2, v16.4s");
  }
  lines.push("add v0.4s, v0.4s, v20.4s", "add v1.4s, v1.4s, v21.4s");
  lines.push("subs x2, x2, #1", "b.ne .L_ntsc_crypto_sha256_block");
  lines.push("rev32 v0.16b, v0.16b", "rev32 v1.16b, v1.16b", "st1 {v0.16b, v1.16b}, [x0]");
  for (let word = 4; word < 8; word++) lines.push(`movi v${word}.2d, #0`);
  lines.push(".L_ntsc_crypto_sha256_done:", "ret");

  lines.push(target.constSection, ".p2align 4", `${kTable}:`);
  for (let index = 0; index < SHA256_K.length; index += 8) {
    lines.push(".word " + SHA256_K.slice(index, index + 8).map((k) => "0x" + k.toString(16).padStart(8, "0")).join(", "));
  }
  lines.push(".text");
}
