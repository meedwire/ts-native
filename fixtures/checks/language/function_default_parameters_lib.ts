// Mesmo formato do caso que quebrou o reuso do M8: funcao EXPORTADA com o ultimo
// parametro opcional por valor padrao, chamada de outro modulo sem ele.
export function defaultParamArmLike(width: number, height: number, inset: number = 0): string {
  return (inset === 0 ? "ok" : "inset=" + inset) + ":" + (width + height + inset);
}
