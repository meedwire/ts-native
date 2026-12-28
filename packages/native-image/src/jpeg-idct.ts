// The integer inverse DCT of libjpeg (jidctint.c, "islow"), so the samples are the ones djpeg gives. Thirteen bits of
// fraction in the constants, two more kept between the column pass and the row pass.
const C0_298 = 2446, C0_390 = 3196, C0_541 = 4433, C0_765 = 6270, C0_899 = 7373, C1_175 = 9633;
const C1_501 = 12299, C1_847 = 15137, C1_961 = 16069, C2_053 = 16819, C2_562 = 20995, C3_072 = 25172;

function sample(value: number): number {
  const centered = value + 128;
  return centered < 0 ? 0 : centered > 255 ? 255 : centered;
}

/**
 * The 64 dequantized coefficients of `block` (natural order) into 8x8 samples of `plane`, from `at`, `stride` bytes per
 * row. `block` is left as it was; `work` is 64 numbers of the caller's, so a decode in another thread shares nothing.
 */
export function inverseDct(block: number[], work: number[], plane: Uint8Array, at: number, stride: number): void {
  for (let column = 0; column < 8; column++) {
    const s1 = block[column + 8] ?? 0, s2 = block[column + 16] ?? 0, s3 = block[column + 24] ?? 0, s4 = block[column + 32] ?? 0;
    const s5 = block[column + 40] ?? 0, s6 = block[column + 48] ?? 0, s7 = block[column + 56] ?? 0, s0 = block[column] ?? 0;
    if ((s1 | s2 | s3 | s4 | s5 | s6 | s7) === 0) {
      const flat = s0 * 4;
      for (let row = 0; row < 64; row += 8) work[column + row] = flat;
      continue;
    }
    const even = (s2 + s6) * C0_541;
    const even2 = even - s6 * C1_847, even3 = even + s2 * C0_765;
    const even0 = (s0 + s4) * 8192, even1 = (s0 - s4) * 8192;
    const t10 = even0 + even3, t13 = even0 - even3, t11 = even1 + even2, t12 = even1 - even2;
    const z5 = (s7 + s3 + s5 + s1) * C1_175;
    const z1 = -(s7 + s1) * C0_899, z2 = -(s5 + s3) * C2_562;
    const z3 = z5 - (s7 + s3) * C1_961, z4 = z5 - (s5 + s1) * C0_390;
    const o0 = s7 * C0_298 + z1 + z3, o1 = s5 * C2_053 + z2 + z4;
    const o2 = s3 * C3_072 + z2 + z3, o3 = s1 * C1_501 + z1 + z4;
    work[column] = (t10 + o3 + 1024) >> 11;
    work[column + 56] = (t10 - o3 + 1024) >> 11;
    work[column + 8] = (t11 + o2 + 1024) >> 11;
    work[column + 48] = (t11 - o2 + 1024) >> 11;
    work[column + 16] = (t12 + o1 + 1024) >> 11;
    work[column + 40] = (t12 - o1 + 1024) >> 11;
    work[column + 24] = (t13 + o0 + 1024) >> 11;
    work[column + 32] = (t13 - o0 + 1024) >> 11;
  }
  for (let row = 0; row < 8; row++) {
    const from = row * 8, to = at + row * stride;
    const s0 = work[from] ?? 0, s1 = work[from + 1] ?? 0, s2 = work[from + 2] ?? 0, s3 = work[from + 3] ?? 0;
    const s4 = work[from + 4] ?? 0, s5 = work[from + 5] ?? 0, s6 = work[from + 6] ?? 0, s7 = work[from + 7] ?? 0;
    if ((s1 | s2 | s3 | s4 | s5 | s6 | s7) === 0) {
      const flat = sample((s0 + 16) >> 5);
      for (let i = 0; i < 8; i++) plane[to + i] = flat;
      continue;
    }
    const even = (s2 + s6) * C0_541;
    const even2 = even - s6 * C1_847, even3 = even + s2 * C0_765;
    const even0 = (s0 + s4) * 8192, even1 = (s0 - s4) * 8192;
    const t10 = even0 + even3, t13 = even0 - even3, t11 = even1 + even2, t12 = even1 - even2;
    const z5 = (s7 + s3 + s5 + s1) * C1_175;
    const z1 = -(s7 + s1) * C0_899, z2 = -(s5 + s3) * C2_562;
    const z3 = z5 - (s7 + s3) * C1_961, z4 = z5 - (s5 + s1) * C0_390;
    const o0 = s7 * C0_298 + z1 + z3, o1 = s5 * C2_053 + z2 + z4;
    const o2 = s3 * C3_072 + z2 + z3, o3 = s1 * C1_501 + z1 + z4;
    plane[to] = sample((t10 + o3 + 131072) >> 18);
    plane[to + 7] = sample((t10 - o3 + 131072) >> 18);
    plane[to + 1] = sample((t11 + o2 + 131072) >> 18);
    plane[to + 6] = sample((t11 - o2 + 131072) >> 18);
    plane[to + 2] = sample((t12 + o1 + 131072) >> 18);
    plane[to + 5] = sample((t12 - o1 + 131072) >> 18);
    plane[to + 3] = sample((t13 + o0 + 131072) >> 18);
    plane[to + 4] = sample((t13 - o0 + 131072) >> 18);
  }
}
