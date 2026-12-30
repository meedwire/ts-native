// Os valores do Firestore: do app para o JSON do protocolo e de volta.
import "native:string";
import { Date } from "native:date";
import { Map } from "native:map";
import { campo, Leitor, type Json } from "../nucleo/json.ts";
import { FirebaseError } from "./app.ts";
import { objeto, texto } from "./pedir.ts";

export type DocumentData = Record<string, unknown>;

const DOIS = (n: number): string => (n < 10 ? "0" + n : String(n));

/** Dias desde 1970 de uma data do calendário, e de volta (Howard Hinnant, "chrono-Compatible Low-Level Date Algorithms"). */
function diasDe(ano: number, mes: number, dia: number): number {
  const a = mes <= 2 ? ano - 1 : ano, era = Math.floor(a / 400), doEra = a - era * 400;
  const doAno = Math.floor((153 * (mes + (mes > 2 ? -3 : 9)) + 2) / 5) + dia - 1;
  return era * 146097 + doEra * 365 + Math.floor(doEra / 4) - Math.floor(doEra / 100) + doAno - 719468;
}

function dataDe(dias: number): string {
  const z = dias + 719468, era = Math.floor(z / 146097), doEra = z - era * 146097;
  const a = Math.floor((doEra - Math.floor(doEra / 1460) + Math.floor(doEra / 36524) - Math.floor(doEra / 146096)) / 365);
  const doAno = doEra - (365 * a + Math.floor(a / 4) - Math.floor(a / 100)), m = Math.floor((5 * doAno + 2) / 153);
  const dia = doAno - Math.floor((153 * m + 2) / 5) + 1, mes = m < 10 ? m + 3 : m - 9;
  return `${String(a + era * 400 + (mes <= 2 ? 1 : 0)).padStart(4, "0")}-${DOIS(mes)}-${DOIS(dia)}`;
}

export class Timestamp {
  /** O `toJSON` do SDK oficial escreve `type`, `seconds` e `nanoseconds`. Aqui são campos, nessa ordem: o `JSON.stringify` do TS Native não chama `toJSON`. */
  readonly type: string;
  readonly seconds: number;
  readonly nanoseconds: number;

  constructor(seconds: number, nanoseconds: number) {
    this.type = "firestore/timestamp/1.0";
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }

  static fromMillis(milliseconds: number): Timestamp {
    const segundos = Math.floor(milliseconds / 1000);
    return new Timestamp(segundos, Math.floor((milliseconds - segundos * 1000) * 1e6));
  }
  static fromDate(date: Date): Timestamp { return Timestamp.fromMillis(date.getTime()); }
  static now(): Timestamp { return Timestamp.fromMillis(Date.now()); }

  toMillis(): number { return this.seconds * 1000 + this.nanoseconds / 1e6; }
  toDate(): Date { return new Date(this.toMillis()); }
  isEqual(other: Timestamp): boolean { return this.seconds === other.seconds && this.nanoseconds === other.nanoseconds; }
}

/** "2026-12-25T10:00:00.123456Z", como o servidor manda: sempre em UTC. */
export function lerInstante(iso: string): Timestamp {
  const numero = (de: number, ate: number): number => Number(iso.slice(de, ate));
  const segundos = diasDe(numero(0, 4), numero(5, 7), numero(8, 10)) * 86400 + numero(11, 13) * 3600 + numero(14, 16) * 60 + numero(17, 19);
  const fracao = iso.charAt(19) === "." ? iso.slice(20, iso.length - 1) : "";
  return new Timestamp(segundos, Number(fracao.padEnd(9, "0")));
}

function escreverInstante(t: Timestamp): string {
  const dias = Math.floor(t.seconds / 86400), resto = t.seconds - dias * 86400;
  return `${dataDe(dias)}T${DOIS(Math.floor(resto / 3600))}:${DOIS(Math.floor(resto / 60) % 60)}:${DOIS(resto % 60)}.${String(t.nanoseconds).padStart(9, "0")}Z`;
}

/** O endereço completo de um documento, `projects/…/documents/orders/abc`. `DocumentReference` é uma. */
export class Endereco {
  constructor(readonly nome: string) {}
}

/** Um ponto no mapa, em graus. */
export class GeoPoint {
  constructor(readonly latitude: number, readonly longitude: number) {
    if (!(latitude >= -90 && latitude <= 90)) throw new FirebaseError("invalid-argument", `A latitude vai de -90 a 90, e veio ${latitude}.`);
    if (!(longitude >= -180 && longitude <= 180)) throw new FirebaseError("invalid-argument", `A longitude vai de -180 a 180, e veio ${longitude}.`);
  }
  isEqual(other: GeoPoint): boolean { return this.latitude === other.latitude && this.longitude === other.longitude; }
}

/** Uma gravação que o servidor calcula: `transformacao` vai em `updateTransforms`, com o `fieldPath`. `null`: o campo sai do documento. */
export class FieldValue {
  constructor(readonly transformacao: () => readonly [string, Json] | null) {}
}

export function serverTimestamp(): FieldValue {
  return new FieldValue(() => ["setToServerValue", "REQUEST_TIME"]);
}

export function arrayUnion(...elements: unknown[]): FieldValue {
  return new FieldValue(() => ["appendMissingElements", objeto([["values", elements.map((e) => codificar(e, "arrayUnion"))]])]);
}

export function arrayRemove(...elements: unknown[]): FieldValue {
  return new FieldValue(() => ["removeAllFromArray", objeto([["values", elements.map((e) => codificar(e, "arrayRemove"))]])]);
}

/** Soma no servidor. Campo ou documento que não existe começa em zero. */
export function increment(n: number): FieldValue {
  return new FieldValue(() => ["increment", numero(n)]);
}

/** Tira o campo do documento, em `updateDoc` ou `setDoc` com `merge`. */
export function deleteField(): FieldValue {
  return new FieldValue(() => null);
}

function recusar(onde: string, motivo: string): never {
  throw new FirebaseError("invalid-argument", `${motivo} (campo ${onde}).`);
}

export function codificar(valor: unknown, onde: string): Json {
  if (valor === null) return objeto([["nullValue", null]]);
  if (valor === undefined) return recusar(onde, "O Firestore não guarda undefined");
  if (typeof valor === "string") return objeto([["stringValue", valor]]);
  if (typeof valor === "boolean") return objeto([["booleanValue", valor]]);
  if (typeof valor === "number") return numero(valor);
  if (typeof valor !== "object") return recusar(onde, `O Firestore não guarda ${typeof valor}`);
  if (valor instanceof Timestamp) return objeto([["timestampValue", escreverInstante(valor)]]);
  if (valor instanceof Date) return objeto([["timestampValue", escreverInstante(Timestamp.fromDate(valor))]]);
  if (valor instanceof Endereco) return objeto([["referenceValue", valor.nome]]);
  if (valor instanceof GeoPoint) return objeto([["geoPointValue", objeto([["latitude", valor.latitude], ["longitude", valor.longitude]])]]);
  if (valor instanceof FieldValue) return recusar(onde, "serverTimestamp(), increment(), arrayUnion(), arrayRemove() e deleteField() não valem dentro de lista nem em consulta");
  if (Array.isArray(valor)) return objeto([["arrayValue", objeto([["values", valor.map((item: unknown) => codificar(item, onde))]])]]);
  const campos = new Map<string, Json>();
  for (const [nome, item] of Object.entries(valor)) campos.set(nome, codificar(item, `${onde}.${nome}`));
  return objeto([["mapValue", objeto([["fields", campos]])]]);
}

function numero(valor: number): Json {
  if (Number.isSafeInteger(valor) && (valor !== 0 || 1 / valor > 0)) return objeto([["integerValue", String(valor)]]);
  return objeto([["doubleValue", Number.isFinite(valor) ? valor : Number.isNaN(valor) ? "NaN" : valor > 0 ? "Infinity" : "-Infinity"]]);
}

// O documento fica guardado como o texto que o servidor mandou. Montado, cada campo é um objeto dentro de outro (`{"stringValue": …}`): dezenas de vezes maior.

type Referencia = (nome: string) => unknown;

/** Um valor do protocolo: `{"<tipo>": <conteúdo>}`. `referencia` monta o `DocumentReference` do endereço que veio. */
function lerValor(l: Leitor, referencia: Referencia): unknown {
  if (!l.entrar("{", "}")) return undefined;
  const valor = lerConteudo(l, l.nome(), referencia);
  while (l.seguir("}")) {
    l.nome();
    l.saltar();
  }
  return valor;
}

function lerConteudo(l: Leitor, tipo: string, referencia: Referencia): unknown {
  if (tipo === "stringValue") return l.cadeia();
  if (tipo === "booleanValue") return l.valor();
  if (tipo === "nullValue") {
    l.saltar();
    return null;
  }
  if (tipo === "integerValue" || tipo === "doubleValue") {
    // Inteiros vêm como texto; os especiais ("NaN", "Infinity") também
    const numero = l.valor();
    return typeof numero === "number" ? numero : Number(texto(numero));
  }
  if (tipo === "timestampValue") return lerInstante(l.cadeia());
  if (tipo === "referenceValue") return referencia(l.cadeia());
  if (tipo === "geoPointValue") {
    // O servidor não manda a coordenada que é zero
    const ponto = l.valor();
    return new GeoPoint(Number(campo(ponto, "latitude") ?? 0), Number(campo(ponto, "longitude") ?? 0));
  }
  if (tipo === "arrayValue") {
    const lista: unknown[] = [];
    if (l.entrar("{", "}")) do {
      if (l.nome() !== "values") l.saltar();
      else if (l.entrar("[", "]")) do lista.push(lerValor(l, referencia)); while (l.seguir("]"));
    } while (l.seguir("}"));
    return lista;
  }
  if (tipo === "mapValue") {
    let mapa: DocumentData = {};
    if (l.entrar("{", "}")) do {
      if (l.nome() === "fields") mapa = lerCampos(l, referencia);
      else l.saltar();
    } while (l.seguir("}"));
    return mapa;
  }
  throw new FirebaseError("unimplemented", `A camada leve não lê ${tipo}.`);
}

function lerCampos(l: Leitor, referencia: Referencia): DocumentData {
  const pares: [string, unknown][] = [];
  if (l.entrar("{", "}")) do {
    const nome = l.nome();
    pares.push([nome, lerValor(l, referencia)]);
  } while (l.seguir("}"));
  return Object.fromEntries(pares);
}

/** `campos`: o texto de `fields`, vazio num documento sem campos. */
export function decodificarCampos(campos: string, referencia: Referencia): DocumentData {
  return campos === "" ? {} : lerCampos(new Leitor(campos), referencia);
}

/** Anda até o valor do campo `nome` do objeto que vem agora. */
function achar(l: Leitor, nome: string): boolean {
  if (l.entrar("{", "}")) do {
    if (l.nome() === nome) return true;
    l.saltar();
  } while (l.seguir("}"));
  return false;
}

/** Um campo só, sem montar os outros. Cada nome de `caminho` entra no mapa do anterior. */
export function decodificarCampo(campos: string, caminho: readonly string[], referencia: Referencia): unknown {
  if (campos === "") return undefined;
  const l = new Leitor(campos);
  let dentro = false;
  for (const nome of caminho) {
    if (dentro && !(achar(l, "mapValue") && achar(l, "fields"))) return undefined;
    if (!achar(l, nome)) return undefined;
    dentro = true;
  }
  return lerValor(l, referencia);
}

/** Nome de campo fora de `[A-Za-z_][A-Za-z_0-9]*` vai entre crases. */
export function escapar(nome: string): string {
  return /^[A-Za-z_][A-Za-z_0-9]*$/.test(nome) ? nome : "`" + nome.replaceAll("\\", "\\\\").replaceAll("`", "\\`") + "`";
}

/** O que uma gravação toca, com o caminho de cada campo: os que têm valor, os que o servidor calcula e os que saem. */
export interface Coleta {
  readonly folhas: Json[];
  readonly calculados: Json[];
  readonly apagados: Json[];
  soma: boolean;
}

/** Como `codificar`, anotando em `coleta` o que há dentro dos mapas. `undefined`: o campo não tem valor, é calculado ou sai. */
export function recolher(valor: unknown, caminho: string, coleta: Coleta): Json | undefined {
  if (valor instanceof FieldValue) {
    const transformacao = valor.transformacao();
    if (transformacao === null) {
      coleta.apagados.push(caminho);
      return undefined;
    }
    const [tipo, conteudo] = transformacao;
    if (tipo === "increment") coleta.soma = true;
    coleta.calculados.push(objeto([["fieldPath", caminho], [tipo, conteudo]]));
    return undefined;
  }
  const ehMapa = typeof valor === "object" && valor !== null && !Array.isArray(valor) && !(valor instanceof Timestamp || valor instanceof Date || valor instanceof Endereco || valor instanceof GeoPoint);
  if (!ehMapa) {
    coleta.folhas.push(caminho);
    return codificar(valor, caminho);
  }
  const itens = Object.entries(valor), campos = new Map<string, Json>();
  if (itens.length === 0) coleta.folhas.push(caminho);
  for (const [nome, item] of itens) {
    const dentro = recolher(item, `${caminho}.${escapar(nome)}`, coleta);
    if (dentro !== undefined) campos.set(nome, dentro);
  }
  return objeto([["mapValue", objeto([["fields", campos]])]]);
}

/** A ordem do Firestore entre tipos: nulo, booleano, número, data, texto, referência, ponto, lista, mapa. */
function posto(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "boolean") return 1;
  if (typeof v === "number") return 2;
  if (v instanceof Timestamp) return 3;
  if (typeof v === "string") return 4;
  if (v instanceof Endereco) return 5;
  return v instanceof GeoPoint ? 6 : 7;
}

/** Listas e mapas ficam empatados: ordenar por eles não é coberto. */
export function comparar(a: unknown, b: unknown): number {
  const tipos = posto(a) - posto(b);
  if (tipos !== 0) return tipos;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "boolean" && typeof b === "boolean") return (a ? 1 : 0) - (b ? 1 : 0);
  if (a instanceof Timestamp && b instanceof Timestamp) return a.seconds === b.seconds ? a.nanoseconds - b.nanoseconds : a.seconds - b.seconds;
  if (a instanceof GeoPoint && b instanceof GeoPoint) return a.latitude === b.latitude ? a.longitude - b.longitude : a.latitude - b.latitude;
  if (a instanceof Endereco && b instanceof Endereco) return a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0;
  return 0;
}
