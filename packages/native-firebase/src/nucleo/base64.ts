// Base64 entre texto binário (um caractere por byte) e texto codificado, sem depender de `atob`, `btoa` ou `Buffer`.
const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function codificarBase64(binario: string): string {
  let saida = "";
  for (let i = 0; i < binario.length; i += 3) {
    const a = binario.charCodeAt(i), b = binario.charCodeAt(i + 1), c = binario.charCodeAt(i + 2);
    const falta = Math.max(0, i + 3 - binario.length);
    const grupo = (a << 16) | ((falta > 1 ? 0 : b) << 8) | (falta > 0 ? 0 : c);
    saida += LETRAS.charAt((grupo >> 18) & 63) + LETRAS.charAt((grupo >> 12) & 63);
    saida += (falta > 1 ? "=" : LETRAS.charAt((grupo >> 6) & 63)) + (falta > 0 ? "=" : LETRAS.charAt(grupo & 63));
  }
  return saida;
}

/** `null` quando o texto não é base64 com preenchimento. */
export function decodificarBase64(codificado: string): string | null {
  if (codificado.length % 4 !== 0) return null;
  const preenchimento = codificado.endsWith("==") ? 2 : codificado.endsWith("=") ? 1 : 0;
  const uteis = codificado.length - preenchimento;
  let saida = "", acumulado = 0, bits = 0;
  for (let i = 0; i < uteis; i++) {
    const valor = LETRAS.indexOf(codificado.charAt(i));
    if (valor < 0) return null;
    acumulado = ((acumulado << 6) | valor) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      saida += String.fromCharCode((acumulado >> bits) & 255);
    }
  }
  return saida;
}
