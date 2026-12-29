/**
 * Passes pos-emissao sobre o TEXTO asm de uma funcao (hoje so arm64). Chamado por `leaveFrame()`.
 *
 * Chaves (lidas a cada chamada; custo zero quando desligado):
 *  - `NTSC_ASM_POST=0`        desliga todos os passes;
 *  - `NTSC_ASM_SAVE_ELIM=0`   desliga a análise e os dois passes;
 *  - `NTSC_ASM_FRAME_ACCESS=0` desliga apenas o endereçamento via sp;
 *  - `NTSC_ASM_NEIGHBOURS=0` desliga apenas a junção de linhas vizinhas;
 *  - `NTSC_ASM_POST_STATS=1`   imprime no stderr, ao sair, funcoes/pares/linhas/tempo do passe;
 *  - `NTSC_ASM_POISON_DEAD=1` troca cada restore removido por um valor-veneno no registrador morto.
 * Funcao com qualquer forma nao modelada fica INTACTA (ver `arm64-parse.ts`).
 */
import { foldFrameAccesses } from "./frame-access";
import { joinNeighbours } from "./neighbours";
import { applySaveElim, analyzeSaveElim } from "./save-elim";

export interface PostPassStats {
  functions: number;
  rejected: number;
  pairsRemoved: number;
  linesRemoved: number;
  rejectReasons: Map<string, number>;
  millis: number;
}

export const postPassStats: PostPassStats = {
  functions: 0,
  rejected: 0,
  pairsRemoved: 0,
  linesRemoved: 0,
  rejectReasons: new Map(),
  millis: 0,
};

function enabled(name: string, onByDefault: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return onByDefault;
  return value !== "0";
}

if (process.env.NTSC_ASM_POST_STATS === "1") {
  process.on("exit", () => {
    const s = postPassStats;
    process.stderr.write(`[asm-post] funcoes=${s.functions} rejeitadas=${s.rejected} pares=${s.pairsRemoved} linhas=${s.linesRemoved} ms=${s.millis.toFixed(0)}\n`);
  });
}

export function postPassEnabled(arch: string): boolean {
  return arch === "arm64" && enabled("NTSC_ASM_POST", POST_ON_BY_DEFAULT);
}

/** Padrao: ligado so depois de todas as provas verdes (ver KNOWN_ISSUES). */
const POST_ON_BY_DEFAULT = true;

/** Reescreve `lines[from..]` (a funcao recem-fechada) no lugar. */
/** Devolve `true` quando removeu linhas (o builder so descarta as linhas vazias nesse caso). */
export function runFramePostPass(arch: string, lines: string[], from: number): boolean {
  if (!postPassEnabled(arch)) return false;
  const started = performance.now();
  const region = lines.slice(from);
  postPassStats.functions += 1;
  let out = region;
  if (enabled("NTSC_ASM_SAVE_ELIM", true)) {
    const analysis = analyzeSaveElim(region);
    if (!analysis.ok) {
      postPassStats.rejected += 1;
      postPassStats.rejectReasons.set(analysis.reason, (postPassStats.rejectReasons.get(analysis.reason) ?? 0) + 1);
    } else {
      if (analysis.removable.length > 0) {
        out = applySaveElim(region, analysis, process.env.NTSC_ASM_POISON_DEAD === "1");
        postPassStats.pairsRemoved += analysis.removable.length;
      }
      if (enabled("NTSC_ASM_FRAME_ACCESS", true)) out = foldFrameAccesses(out, analysis);
    }
  }
  if (enabled("NTSC_ASM_NEIGHBOURS", true)) out = joinNeighbours(out);
  if (out !== region) {
    for (let i = 0; i < out.length; i += 1) {
      const line = out[i] ?? "";
      if (line === "" && region[i] !== "") postPassStats.linesRemoved += 1;
      lines[from + i] = line;
    }
  }
  postPassStats.millis += performance.now() - started;
  return out !== region;
}
