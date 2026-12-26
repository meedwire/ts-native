// GUID como DADO: 16 bytes no layout do Windows (Data1/2/3 little-endian, Data4 em
// ordem de texto). O texto e o do cabecalho, `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`.
import "native:string";
import { mem } from "native:mem";
import type { usize } from "native:ffi";

function win32HexValue(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

/**
 * Escreve o GUID em `destination` (16 bytes). `false` quando o texto nao e um GUID,
 * sem escrever nada parcial alem de bytes ja validos.
 */
export function win32WriteGuid(destination: usize, text: string): boolean {
  if (text.length !== 36) return false;
  // Posicoes dos pares hex no texto, na ordem dos bytes de saida.
  const starts = [6, 4, 2, 0, 11, 9, 16, 14, 19, 21, 24, 26, 28, 30, 32, 34];
  for (let i = 0; i < 16; i++) {
    const start = starts[i];
    if (start === undefined) return false;
    const high = win32HexValue(text.charCodeAt(start));
    const low = win32HexValue(text.charCodeAt(start + 1));
    if (high < 0 || low < 0) return false;
    mem.writeU8(destination, i, high * 16 + low);
  }
  return text.charCodeAt(8) === 45 && text.charCodeAt(13) === 45 && text.charCodeAt(18) === 45 && text.charCodeAt(23) === 45;
}
