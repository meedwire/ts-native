// O runtime copia os dois operandos de cada concatenação. Juntar pares
// mantém cada byte em apenas uma cópia por rodada, inclusive no alvo nativo.
export function joinTextChunks(chunks: string[], tail: string): string {
  if (chunks.length === 0) return tail;
  let level = chunks;
  while (level.length > 1) {
    const next: string[] = [];
    let i = 0;
    while (i + 1 < level.length) {
      next.push((level[i] ?? "") + (level[i + 1] ?? ""));
      i += 2;
    }
    if (i < level.length) next.push(level[i] ?? "");
    level = next;
  }
  return (level[0] ?? "") + tail;
}
