import { nativo } from "../plataformas/nativo.ts";

/** O relógio do pacote `times` vezes mais rápido, até chamar o que devolve: as esperas são as de verdade, e o teste não. */
export function hurry(times: number): () => void {
  const { agora, agendar } = nativo.relogio, start = agora();
  Object.assign(nativo.relogio, { agora: () => start + (agora() - start) * times, agendar: (ms: number, act: () => void) => agendar(ms / times, act) });
  return () => { Object.assign(nativo.relogio, { agora, agendar }); };
}

export async function until(what: string, ready: () => boolean, ms = 20_000): Promise<number> {
  const start = performance.now();
  while (!ready()) {
    if (performance.now() - start > ms) throw new Error("não chegou: " + what);
    await Bun.sleep(5);
  }
  return performance.now() - start;
}
