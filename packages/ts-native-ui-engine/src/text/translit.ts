// Transliteracao de codepoint para ASCII: a REGRA UNICA de quais glifos a medida e o desenho tratam como iguais.
//
// A medida (fallback-metrics.ts) soma avancos de texto ja transliterado; o kerning de pares (medida E quads) usa a
// MESMA chave. Modulo puro (sem imports de native:*), para o gerador, a medida e o construtor de quads do device
// compartilharem a mesma tabela: um acento (e/e com acento, A/A com crase) escolhe a mesma classe de kerning dos dois lados.

export function fontTransliterateCodepoint(cp: number): number {
  if (cp === 10) return 10;
  if (cp === 13) return 13;
  if (cp === 9) return 9;
  if (cp >= 32 && cp <= 126) return cp;
  if (cp === 0x00a0) return 32;
  switch (cp) {
    case 0x00a2: return 99;
    case 0x00a3: return 76;
    case 0x00a5: return 89;
    case 0x20ac: return 69;
    case 0x00a9: return 67;
    case 0x00ae: return 82;
    case 0x2122: return 84;
    case 0x2022: return 42;
    case 0x221a: return 86;
    case 0x03c0: return 112;
    case 0x00f7: return 47;
    case 0x00d7: return 120;
    case 0x00a7: return 83;
    case 0x0394: return 68;
    case 0x00b0: return 111;
    case 0x2713: return 118;
    case 0x2013: case 0x2014: return 45;
    case 0x2018: case 0x2019: case 0x2039: case 0x203a: return 39;
    case 0x201a: return 44;
    case 0x201c: case 0x201d: case 0x201e: return 34;
    case 0x2026: return 46;
    case 0x2044: return 47;
    case 0x00c0: case 0x00c1: case 0x00c2: case 0x00c3: case 0x00c4: case 0x00c5: return 65;
    case 0x00e0: case 0x00e1: case 0x00e2: case 0x00e3: case 0x00e4: case 0x00e5: return 97;
    case 0x00c7: return 67;
    case 0x00e7: return 99;
    case 0x00c8: case 0x00c9: case 0x00ca: case 0x00cb: return 69;
    case 0x00e8: case 0x00e9: case 0x00ea: case 0x00eb: return 101;
    case 0x00cc: case 0x00cd: case 0x00ce: case 0x00cf: return 73;
    case 0x00ec: case 0x00ed: case 0x00ee: case 0x00ef: return 105;
    case 0x00d1: return 78;
    case 0x00f1: return 110;
    case 0x00d2: case 0x00d3: case 0x00d4: case 0x00d5: case 0x00d6: case 0x00d8: return 79;
    case 0x00f2: case 0x00f3: case 0x00f4: case 0x00f5: case 0x00f6: case 0x00f8: return 111;
    case 0x00d9: case 0x00da: case 0x00db: case 0x00dc: return 85;
    case 0x00f9: case 0x00fa: case 0x00fb: case 0x00fc: return 117;
    case 0x00dd: return 89;
    case 0x00fd: case 0x00ff: return 121;
    case 0x00df: return 115;
    case 0x00c6: return 65;
    case 0x00e6: return 97;
    case 0x00de: return 84;
    case 0x00fe: return 116;
    case 0x00ba: return 111;
    case 0x00aa: return 97;
    default: return 63;
  }
}

// Pontos fora do ASCII que o atlas desenha com o avanco do PROPRIO glifo: Latin-1 (160..255) e, nesta ordem, os extras. E a lista unica: a
// medida e o desenho (box-tree/text.ts), o gerador dos atlas (gen-font-metrics.ts) e as fontes do app (font-bake/bake.ts) a leem; so
// `kNtuiExtraCodepoints` (scripts/generate/text-oracle/font_manager.c) a repete, e o gerador recusa se faltar um ponto la. `advances` de
// BundledFaceMetrics guarda os 95 do ASCII (32..126) e, DEPOIS, um avanco por ponto desta lista, NESTA ordem.
export const FONT_EXTRA_POINTS: readonly number[] = [
  0x03c0, 0x0394, 0x221a, 0x2022, 0x2713, 0x2122, 0x20ac, 0x2212,
  // Travessoes, aspas, reticencias, setas, comparacoes e formas.
  0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021, 0x2026, 0x2030, 0x2039, 0x203a, 0x2044,
  0x2190, 0x2191, 0x2192, 0x2193, 0x2194, 0x2248, 0x2260, 0x2264, 0x2265, 0x25a0, 0x25b2, 0x25bc,
  // Teclas, marcas e icones: no Roboto, desenhados por DejaVu Sans (scripts/generate/add-symbols-to-roboto.py).
  0x2318, 0x2325, 0x21e7, 0x2303, 0x23ce, 0x232b, 0x2715, 0x22ee, 0x22ef, 0x2605, 0x2606, 0x25cf, 0x25cb, 0x25b6, 0x25c0, 0x2630, 0x2665, 0x221e,
];
export const FONT_EXTRA_ADVANCE_ASCII_COUNT = 95;

export function fontExtraAdvanceCodepoints(): number[] {
  const out: number[] = [];
  for (let cp = 160; cp <= 255; cp += 1) out.push(cp);
  for (const cp of FONT_EXTRA_POINTS) out.push(cp);
  return out;
}

// Posicao do ponto na lista acima (sem o deslocamento dos 95 do ASCII); -1 = o atlas nao tem o glifo.
export function fontExtraAdvanceSlot(cp: number): number {
  if (cp >= 160 && cp <= 255) return cp - 160;
  const at = FONT_EXTRA_POINTS.indexOf(cp);
  return at < 0 ? -1 : 96 + at;
}

// The digits of equal width of a font of the app have these points in its table (private ones, that no text has).
export const TABULAR_DIGITS = 57344;
