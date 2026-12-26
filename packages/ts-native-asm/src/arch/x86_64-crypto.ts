/**
 * native:crypto kernels for x86_64: AES-128 with AES-NI and GHASH with
 * `pclmulqdq` (SSSE3 `pshufb` and SSE4.1 `pinsrd` as glue). SHA-256 has no
 * kernel here: `hasSha256()` is false and the entry point traps. Contracts in
 * packages/ts-native-compiler/src/features/crypto/README.md.
 *
 * Leaf helpers on the compiler's private SysV convention: arguments in
 * rdi/rsi/rdx/rcx/r8, only caller-saved registers are written (rbx, clobbered
 * by `cpuid`, is saved). They branch only on public lengths; stack scratch for
 * a partial block is zeroed before return.
 */

export interface X86CryptoTarget {
  /** Section for read-only binary data (never a C-string section). */
  constSection: string;
}

/** Four-bit reversal: the pshufb tables that reverse the bits of every byte. */
const NIBBLE_REVERSE = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15];

/** state ^= k0, then nine aesenc and one aesenclast with keys xmm5..xmm15. */
function aesRounds(lines: string[], states: readonly string[]): void {
  for (const state of states) lines.push(`pxor %xmm5, ${state}`);
  for (let key = 6; key <= 14; key++) {
    for (const state of states) lines.push(`aesenc %xmm${key}, ${state}`);
  }
  for (const state of states) lines.push(`aesenclast %xmm15, ${state}`);
}

/** `state` <- counter block with lane 3 = big-endian(r9d + offset). */
function counterBlock(lines: string[], state: string, offset: number): void {
  lines.push(offset === 0 ? "movl %r9d, %eax" : `leal ${offset}(%r9), %eax`);
  lines.push("bswapl %eax", `movdqu (%rsi), ${state}`, `pinsrd $3, %eax, ${state}`);
}

/** Reverse the bits of every byte of `reg` (xmm8 = 0x0f mask, xmm9/xmm10 tables). */
function reflectBytes(lines: string[], reg: string): void {
  lines.push(`movdqa ${reg}, %xmm11`, "pand %xmm8, %xmm11", `psrlw $4, ${reg}`, `pand %xmm8, ${reg}`);
  lines.push("movdqa %xmm9, %xmm12", "pshufb %xmm11, %xmm12");
  lines.push("movdqa %xmm10, %xmm11", `pshufb ${reg}, %xmm11`, "por %xmm12, %xmm11", `movdqa %xmm11, ${reg}`);
}

/** xmm0 <- xmm0 · xmm1 in the bit-reflected GF(2^128); xmm7 = 0x87. */
function ghashMultiply(lines: string[]): void {
  lines.push("movdqa %xmm0, %xmm2", "pclmulqdq $0x00, %xmm1, %xmm2"); // lo = a0·b0
  lines.push("movdqa %xmm0, %xmm3", "pclmulqdq $0x11, %xmm1, %xmm3"); // hi = a1·b1
  lines.push("movdqa %xmm0, %xmm4", "pclmulqdq $0x01, %xmm1, %xmm4"); // a1·b0
  lines.push("pclmulqdq $0x10, %xmm1, %xmm0", "pxor %xmm4, %xmm0"); // mid = a0·b1 ^ a1·b0
  lines.push("movdqa %xmm0, %xmm4", "pslldq $8, %xmm4", "psrldq $8, %xmm0");
  lines.push("pxor %xmm4, %xmm2", "pxor %xmm0, %xmm3"); // L, U
  // x^128 = x^7 + x^2 + x + 1: L ^ U.l·r ^ (U.h·r << 64) ^ (U.h·r).h·r
  lines.push("movdqa %xmm3, %xmm4", "pclmulqdq $0x00, %xmm7, %xmm4", "pxor %xmm4, %xmm2");
  lines.push("movdqa %xmm3, %xmm4", "pclmulqdq $0x01, %xmm7, %xmm4");
  lines.push("movdqa %xmm4, %xmm5", "pslldq $8, %xmm5", "pxor %xmm5, %xmm2");
  lines.push("psrldq $8, %xmm4", "pclmulqdq $0x00, %xmm7, %xmm4", "pxor %xmm4, %xmm2");
  lines.push("movdqa %xmm2, %xmm0");
}

export function emitX86CryptoHelpers(lines: string[], target: X86CryptoTarget): void {
  lines.push(".text");

  // ---- detection: cpuid.1:ECX AES(25), PCLMULQDQ(1), SSSE3(9), SSE4.1(19)
  lines.push("_ntsc_crypto_has_aes:");
  lines.push("pushq %rbx", "movl $1, %eax", "xorl %ecx, %ecx", "cpuid", "movl %ecx, %eax");
  lines.push("andl $0x02080202, %eax", "cmpl $0x02080202, %eax", "sete %al", "movzbl %al, %eax");
  lines.push("popq %rbx", "ret");
  lines.push("_ntsc_crypto_has_sha256:", "xorl %eax, %eax", "ret");
  lines.push("_ntsc_crypto_sha256_blocks:", "ud2");

  // ---- aes128_expand_key(rdi key, rsi schedule) -------------------------
  lines.push("_ntsc_crypto_aes128_expand_key:");
  lines.push("movdqu (%rdi), %xmm1", "movdqu %xmm1, (%rsi)");
  const rcon = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];
  for (let round = 0; round < 10; round++) {
    lines.push(`aeskeygenassist $0x${rcon[round]!.toString(16)}, %xmm1, %xmm2`, "pshufd $0xff, %xmm2, %xmm2");
    lines.push("movdqa %xmm1, %xmm3");
    for (let step = 0; step < 3; step++) lines.push("pslldq $4, %xmm3", "pxor %xmm3, %xmm1");
    lines.push("pxor %xmm2, %xmm1", `movdqu %xmm1, ${16 * (round + 1)}(%rsi)`);
  }
  lines.push("pxor %xmm1, %xmm1", "pxor %xmm2, %xmm2", "pxor %xmm3, %xmm3", "ret");

  // ---- aes128_encrypt(rdi schedule, rsi input, rdx output) --------------
  lines.push("_ntsc_crypto_aes128_encrypt:");
  lines.push("movdqu (%rsi), %xmm0", "movdqu (%rdi), %xmm1", "pxor %xmm1, %xmm0");
  for (let key = 1; key <= 9; key++) lines.push(`movdqu ${16 * key}(%rdi), %xmm1`, "aesenc %xmm1, %xmm0");
  lines.push("movdqu 160(%rdi), %xmm1", "aesenclast %xmm1, %xmm0", "movdqu %xmm0, (%rdx)");
  lines.push("pxor %xmm1, %xmm1", "ret");

  // ---- aes128_ctr(rdi schedule, rsi counter, rdx data, rcx length), in place
  lines.push("_ntsc_crypto_aes128_ctr:");
  for (let key = 0; key <= 10; key++) lines.push(`movdqu ${16 * key}(%rdi), %xmm${5 + key}`);
  lines.push("movl 12(%rsi), %r9d", "bswapl %r9d");
  lines.push("L_ntsc_crypto_ctr4:", "cmpq $64, %rcx", "jb L_ntsc_crypto_ctr1");
  for (let lane = 0; lane < 4; lane++) counterBlock(lines, `%xmm${lane}`, lane);
  aesRounds(lines, ["%xmm0", "%xmm1", "%xmm2", "%xmm3"]);
  for (let lane = 0; lane < 4; lane++) {
    lines.push(`movdqu ${16 * lane}(%rdx), %xmm4`, `pxor %xmm4, %xmm${lane}`, `movdqu %xmm${lane}, ${16 * lane}(%rdx)`);
  }
  lines.push("addq $64, %rdx", "addl $4, %r9d", "subq $64, %rcx", "jmp L_ntsc_crypto_ctr4");
  lines.push("L_ntsc_crypto_ctr1:", "cmpq $16, %rcx", "jb L_ntsc_crypto_ctr_tail");
  counterBlock(lines, "%xmm0", 0);
  aesRounds(lines, ["%xmm0"]);
  lines.push("movdqu (%rdx), %xmm4", "pxor %xmm4, %xmm0", "movdqu %xmm0, (%rdx)");
  lines.push("addq $16, %rdx", "addl $1, %r9d", "subq $16, %rcx", "jmp L_ntsc_crypto_ctr1");
  lines.push("L_ntsc_crypto_ctr_tail:", "testq %rcx, %rcx", "jz L_ntsc_crypto_ctr_done");
  counterBlock(lines, "%xmm0", 0);
  aesRounds(lines, ["%xmm0"]);
  lines.push("subq $16, %rsp", "movdqu %xmm0, (%rsp)", "xorl %r10d, %r10d");
  lines.push("L_ntsc_crypto_ctr_tail_byte:");
  lines.push("movzbl (%rdx,%r10), %eax", "xorb (%rsp,%r10), %al", "movb %al, (%rdx,%r10)");
  lines.push("incq %r10", "cmpq %rcx, %r10", "jb L_ntsc_crypto_ctr_tail_byte");
  lines.push("pxor %xmm0, %xmm0", "movdqu %xmm0, (%rsp)", "addq $16, %rsp", "addl $1, %r9d");
  lines.push("L_ntsc_crypto_ctr_done:", "movl %r9d, %eax", "bswapl %eax", "movl %eax, 12(%rsi)");
  for (let reg = 0; reg <= 4; reg++) lines.push(`pxor %xmm${reg}, %xmm${reg}`);
  lines.push("ret");

  // ---- ghash(rdi h, rsi acc, rdx data, rcx length) ----------------------
  lines.push("_ntsc_crypto_ghash:");
  lines.push("movdqu L_ntsc_crypto_nibble_mask(%rip), %xmm8");
  lines.push("movdqu L_ntsc_crypto_nibble_reverse_high(%rip), %xmm9");
  lines.push("movdqu L_ntsc_crypto_nibble_reverse(%rip), %xmm10");
  lines.push("movdqu L_ntsc_crypto_ghash_poly(%rip), %xmm7");
  lines.push("movdqu (%rdi), %xmm1");
  reflectBytes(lines, "%xmm1");
  lines.push("movdqu (%rsi), %xmm0");
  reflectBytes(lines, "%xmm0");
  lines.push("L_ntsc_crypto_ghash_block:", "cmpq $16, %rcx", "jb L_ntsc_crypto_ghash_tail");
  lines.push("movdqu (%rdx), %xmm6");
  reflectBytes(lines, "%xmm6");
  lines.push("pxor %xmm6, %xmm0");
  ghashMultiply(lines);
  lines.push("addq $16, %rdx", "subq $16, %rcx", "jmp L_ntsc_crypto_ghash_block");
  lines.push("L_ntsc_crypto_ghash_tail:", "testq %rcx, %rcx", "jz L_ntsc_crypto_ghash_done");
  lines.push("subq $16, %rsp", "pxor %xmm6, %xmm6", "movdqu %xmm6, (%rsp)", "xorl %r10d, %r10d");
  lines.push("L_ntsc_crypto_ghash_tail_byte:");
  lines.push("movzbl (%rdx,%r10), %eax", "movb %al, (%rsp,%r10)", "incq %r10", "cmpq %rcx, %r10", "jb L_ntsc_crypto_ghash_tail_byte");
  lines.push("movdqu (%rsp), %xmm6", "pxor %xmm2, %xmm2", "movdqu %xmm2, (%rsp)", "addq $16, %rsp");
  reflectBytes(lines, "%xmm6");
  lines.push("pxor %xmm6, %xmm0");
  ghashMultiply(lines);
  lines.push("L_ntsc_crypto_ghash_done:");
  reflectBytes(lines, "%xmm0");
  lines.push("movdqu %xmm0, (%rsi)", "pxor %xmm1, %xmm1", "ret");

  lines.push(target.constSection, ".p2align 4");
  const bytes = (values: readonly number[]): string => ".byte " + values.join(", ");
  lines.push("L_ntsc_crypto_nibble_mask:", bytes(new Array(16).fill(15)));
  // Low nibble i -> reverse(i) in the high nibble; high nibble i -> reverse(i).
  lines.push("L_ntsc_crypto_nibble_reverse_high:", bytes(NIBBLE_REVERSE.map((value) => value << 4)));
  lines.push("L_ntsc_crypto_nibble_reverse:", bytes(NIBBLE_REVERSE));
  lines.push("L_ntsc_crypto_ghash_poly:", bytes([0x87, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
  lines.push(".text");
}
