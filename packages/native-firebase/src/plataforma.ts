// Tudo o que o núcleo pede ao ambiente. Nenhum outro arquivo do núcleo toca em global de plataforma.

export type Cancelar = () => void;

/** Nome e valor. */
export type Par = readonly [string, string];

export interface Pedido {
  readonly metodo: "GET" | "POST";
  readonly url: string;
  readonly cabecalhos: readonly Par[];
  readonly corpo: string | null;
}

/** A resposta chega nesta ordem: `inicio`, zero ou mais `texto`, e um só entre `fim` e `erro`. Depois de cancelar, não chega mais nada. */
export interface OuvinteDeResposta {
  inicio(status: number, cabecalho: (nome: string) => string | null): void;
  /** Pedaço já decodificado de UTF-8, assim que chega da rede. */
  texto(pedaco: string): void;
  fim(): void;
  erro(motivo: string): void;
}

export interface Rede {
  abrir(pedido: Pedido, ouvinte: OuvinteDeResposta): Cancelar;
}

export interface Relogio {
  agora(): number;
  agendar(ms: number, acao: () => void): Cancelar;
}

export interface Aleatorio {
  bytes(quantos: number): Uint8Array;
}

export interface Plataforma {
  readonly rede: Rede;
  readonly relogio: Relogio;
  readonly aleatorio: Aleatorio;
}

let atual: Plataforma | null = null;

/** Chamada uma vez, pela entrada do pacote, antes de qualquer uso. */
export function definirPlataforma(plataforma: Plataforma): void {
  atual = plataforma;
}

export function plataforma(): Plataforma {
  if (atual === null) throw new Error("native-firebase: nenhuma plataforma definida");
  return atual;
}
