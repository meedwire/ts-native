// Os dados do Realtime Database como árvore que não muda: gravar num caminho copia só o que está acima dele. Ordem, `val()` e resumo (hash) são os
// do SDK oficial (packages/database/src/core/snap, Apache 2.0): o servidor compara o resumo, e a ordem decide quem entra num limite.
import "native:string";
import { createHash } from "native:crypto";
import { Map } from "native:map";
import type { Json } from "../nucleo/json.ts";
import { objeto } from "./pedir.ts";

export const PRIMEIRO_NOME = "[MIN_NAME]", ULTIMO_NOME = "[MAX_NAME]";
/** Os índices que não são um campo. Sem `orderBy`, a ordem é a da prioridade, que esta camada não grava mas respeita. */
export const POR_PRIORIDADE = ".priority", POR_CHAVE = ".key", POR_VALOR = ".value";

const SEM_FILHOS: Map<string, No> = new Map<string, No>();

/** O número de um nome que é um inteiro de 32 bits, ou `null`. */
function inteiro(nome: string): number | null {
  if (!/^-?\d{1,20}$/.test(nome)) return null;
  const n = Number(nome);
  return n >= -2147483648 && n <= 2147483647 && /^-?0*\d{1,10}$/.test(nome) ? n : null;
}

/** Inteiros primeiro, em ordem de número; depois texto. */
export function compararNomes(a: string, b: string): number {
  if (a === b) return 0;
  if (a === PRIMEIRO_NOME || b === ULTIMO_NOME) return -1;
  if (b === PRIMEIRO_NOME || a === ULTIMO_NOME) return 1;
  const na = inteiro(a), nb = inteiro(b);
  if (na !== null) return nb === null ? -1 : na === nb ? a.length - b.length : na - nb;
  return nb !== null ? 1 : a < b ? -1 : 1;
}

/** Vazio, verdadeiro ou falso, número, texto, pasta. */
function grupo(no: No): number {
  const { valor } = no;
  if (valor === null) return no.filhos.size === 0 ? 0 : 5;
  return typeof valor === "boolean" ? 2 : typeof valor === "number" ? 3 : typeof valor === "string" ? 4 : 1;
}

export function compararNos(a: No, b: No): number {
  const ga = grupo(a), gb = grupo(b), va = a.valor, vb = b.valor;
  if (ga !== gb) return ga - gb;
  if (typeof va === "number" && typeof vb === "number") return va - vb;
  if (typeof va === "string" && typeof vb === "string") return va === vb ? 0 : va < vb ? -1 : 1;
  if (typeof va === "boolean" && typeof vb === "boolean") return Number(va) - Number(vb);
  return 0;
}

function resumir(texto: string): string {
  return createHash("sha1").update(texto).digest("base64");
}

function folhaPorExtenso(valor: Json): string {
  if (typeof valor !== "number") return `${typeof valor}:${String(valor)}:`;
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, valor);
  let hexadecimal = "";
  for (const byte of bytes) hexadecimal += byte.toString(16).padStart(2, "0");
  return `number:${hexadecimal}:`;
}

export type Filho = readonly [string, No];

export class No {
  private guardado: string | null = null;
  private emOrdem: readonly Filho[] | null = null;
  /** Ou tem `valor`, ou tem `filhos`; sem nenhum dos dois, não existe. Um valor do servidor (`{".sv": …}`) ainda por calcular é um `Map` em `valor`. */
  constructor(readonly valor: Json, readonly filhos: Map<string, No>, readonly prioridade: Json) {}

  get existe(): boolean { return this.valor !== null || this.filhos.size > 0; }

  em(caminho: readonly string[]): No {
    let no: No = this;
    for (const nome of caminho) no = no.filhos.get(nome) ?? VAZIO;
    return no;
  }

  /** A árvore com `novo` naquele caminho. */
  com(caminho: readonly string[], novo: No, desde: number = 0): No {
    const nome = caminho[desde];
    if (nome === undefined) return novo;
    if (nome === ".priority") return this.existe ? new No(this.valor, this.filhos, novo.valor) : this;
    const atual = this.filhos.get(nome) ?? VAZIO, trocado = atual.com(caminho, novo, desde + 1);
    if (trocado === atual || (!trocado.existe && !atual.existe)) return this;
    const filhos = new Map<string, No>();
    this.filhos.forEach((filho, n) => { if (n !== nome || trocado.existe) filhos.set(n, n === nome ? trocado : filho); });
    if (!atual.existe) filhos.set(nome, trocado);
    return filhos.size === 0 ? VAZIO : new No(null, filhos, this.prioridade);
  }

  ordenados(indice: string): readonly Filho[] {
    const pronta = this.emOrdem;
    if (indice === POR_PRIORIDADE && pronta !== null) return pronta;
    const lista: Filho[] = [];
    this.filhos.forEach((filho, nome) => { lista.push([nome, filho]); });
    const ordem = ordemDe(indice);
    lista.sort((a, b) => ordem(a, b));
    if (indice === POR_PRIORIDADE) this.emOrdem = lista;
    return lista;
  }

  /** O que o servidor compara para saber se o que está aqui ainda vale. */
  resumo(): string {
    const pronto = this.guardado;
    if (pronto !== null) return pronto;
    let texto = "";
    if (this.existe) {
      if (this.prioridade !== null) texto = "priority:" + folhaPorExtenso(this.prioridade);
      if (this.valor !== null) texto += folhaPorExtenso(this.valor).slice(0, -1);
      else for (const [nome, filho] of this.ordenados(POR_PRIORIDADE)) texto += `:${nome}:${filho.resumo()}`;
      texto = resumir(texto);
    }
    this.guardado = texto;
    return texto;
  }

  /** Em objetos comuns. Pasta com nomes 0, 1, 2… e mais da metade preenchida vira lista, com `undefined` nos buracos. */
  val(): unknown {
    if (this.valor !== null || this.filhos.size === 0) return this.valor;
    const filhos = this.ordenados(POR_PRIORIDADE);
    let maior = 0, lista = true;
    for (const [nome] of filhos) {
      if (!/^(0|[1-9]\d*)$/.test(nome)) { lista = false; break; }
      maior = Math.max(maior, Number(nome));
    }
    if (!lista || maior >= 2 * filhos.length) return Object.fromEntries(filhos.map(([nome, filho]): [string, unknown] => [nome, filho.val()]));
    const itens: unknown[] = [];
    for (let i = 0; i <= maior; i++) itens.push(this.filhos.get(String(i))?.val());
    return itens;
  }

  /** Como vai ao servidor: sem listas e com as prioridades. */
  json(): Json {
    const { valor, prioridade } = this, campos: [string, Json][] = [];
    if (valor !== null && prioridade === null) return valor;
    if (!this.existe) return null;
    if (valor !== null) campos.push([".value", valor]);
    for (const [nome, filho] of this.ordenados(POR_PRIORIDADE)) campos.push([nome, filho.json()]);
    if (prioridade !== null) campos.push([".priority", prioridade]);
    return objeto(campos);
  }
}

export const VAZIO = new No(null, SEM_FILHOS, null);

export function iguais(a: No, b: No): boolean {
  if (a === b) return true;
  if (compararNos(a, b) !== 0 || a.prioridade !== b.prioridade || a.filhos.size !== b.filhos.size) return false;
  let sao = true;
  a.filhos.forEach((filho, nome) => {
    if (!sao) return;
    const outro = b.filhos.get(nome);
    sao = outro !== undefined && iguais(filho, outro);
  });
  return sao;
}

/** A árvore de um JSON do servidor ou do app. O que é nulo ou vazio não existe. */
export function plantar(valor: Json | undefined): No {
  if (valor === undefined || valor === null) return VAZIO;
  if (typeof valor === "string" || typeof valor === "number" || typeof valor === "boolean") return new No(valor, SEM_FILHOS, null);
  const filhos = new Map<string, No>();
  if (Array.isArray(valor)) {
    valor.forEach((item, i) => {
      const filho = plantar(item);
      if (filho.existe) filhos.set(String(i), filho);
    });
    return filhos.size === 0 ? VAZIO : new No(null, filhos, null);
  }
  const prioridade = valor.get(".priority") ?? null;
  if (valor.has(".sv")) return new No(valor, SEM_FILHOS, null);
  if (valor.has(".value")) {
    const folha = valor.get(".value") ?? null;
    return folha === null ? VAZIO : new No(folha, SEM_FILHOS, prioridade);
  }
  valor.forEach((item, nome) => {
    if (nome.startsWith(".")) return;
    const filho = plantar(item);
    if (filho.existe) filhos.set(nome, filho);
  });
  return filhos.size === 0 ? VAZIO : new No(null, filhos, prioridade);
}

/** O caminho sem barras sobrando. */
export function partir(caminho: string): string[] {
  return caminho.split("/").filter((nome) => nome !== "");
}

/** O que se compara num filho, para um índice. */
function peso(no: No, indice: string, partes: readonly string[]): No {
  if (indice === POR_VALOR) return no;
  return indice === POR_PRIORIDADE ? (no.prioridade === null ? VAZIO : new No(no.prioridade, SEM_FILHOS, null)) : no.em(partes);
}

export function ordemDe(indice: string): (a: Filho, b: Filho) => number {
  if (indice === POR_CHAVE) return (a, b) => compararNomes(a[0], b[0]);
  const partes = partir(indice);
  return (a, b) => {
    const dif = compararNos(peso(a[1], indice, partes), peso(b[1], indice, partes));
    return dif !== 0 ? dif : compararNomes(a[0], b[0]);
  };
}

/** Uma ponta de `startAt`, `endBefore`… `nome` desempata; `mandar`: o app, ou o sentido da ponta, o deu, e ele vai ao servidor. */
export interface Ponta {
  readonly valor: Json;
  readonly nome: string;
  readonly mandar: boolean;
  readonly aberta: boolean;
}

/** O que uma consulta pede, além do caminho. */
export class Filtro {
  readonly fio: Json;
  readonly id: string;
  private readonly partes: readonly string[];

  constructor(readonly indice: string, readonly inicio: Ponta | null, readonly fim: Ponta | null, readonly limite: number, readonly doFim: boolean, escrever: (valor: Json) => string) {
    const campos: [string, Json][] = [];
    // Em ordem de nome, para o `id` não depender da ordem em que o app montou a consulta
    if (fim !== null) campos.push(["ein", !fim.aberta]);
    if (fim !== null && fim.mandar) campos.push(["en", fim.nome]);
    if (fim !== null) campos.push(["ep", fim.valor]);
    if (indice !== POR_PRIORIDADE) campos.push(["i", indice]);
    if (limite > 0) campos.push(["l", limite]);
    if (inicio !== null) campos.push(["sin", !inicio.aberta]);
    if (inicio !== null && inicio.mandar) campos.push(["sn", inicio.nome]);
    if (inicio !== null) campos.push(["sp", inicio.valor]);
    if (limite > 0) campos.push(["vf", doFim ? "r" : "l"]);
    this.fio = objeto(campos);
    this.id = escrever(this.fio);
    this.partes = partir(indice);
  }

  /** Só muda a ordem: o servidor manda a pasta inteira, e uma escuta sem filtro serve. */
  get levaTudo(): boolean { return this.inicio === null && this.fim === null && this.limite === 0; }

  private comparar([nome, no]: Filho, ponta: Ponta): number {
    const { valor } = ponta;
    if (this.indice === POR_CHAVE) return typeof valor === "string" ? compararNomes(nome, valor) : 0;
    const dif = compararNos(peso(no, this.indice, this.partes), plantar(valor));
    return dif !== 0 ? dif : compararNomes(nome, ponta.nome);
  }

  /** Só os filhos que a consulta quer. */
  janela(no: No): No {
    if (this.levaTudo) return no;
    const { inicio, fim, limite } = this;
    let dentro = no.ordenados(this.indice).filter((filho) => {
      const antes = inicio === null ? 1 : this.comparar(filho, inicio), depois = fim === null ? -1 : this.comparar(filho, fim);
      return (antes > 0 || (antes === 0 && inicio !== null && !inicio.aberta)) && (depois < 0 || (depois === 0 && fim !== null && !fim.aberta));
    });
    if (limite > 0 && dentro.length > limite) dentro = this.doFim ? dentro.slice(dentro.length - limite) : dentro.slice(0, limite);
    if (dentro.length === no.filhos.size && no.valor === null) return no;
    const filhos = new Map<string, No>();
    for (const [nome, filho] of dentro) filhos.set(nome, filho);
    return filhos.size === 0 ? VAZIO : new No(null, filhos, no.prioridade);
  }
}
