// `firebase/firestore` para o ts-native: os nomes e assinaturas oficiais do que a camada leve cobre (README.md).
// Sem cache: gravar espera o servidor, e a tela muda quando a escuta traz a mudança.
import "native:string";
import { Map } from "native:map";
import { campo, escreverJson, type Json } from "../nucleo/json.ts";
import type { Par } from "../plataforma.ts";
import { nativo } from "../plataformas/nativo.ts";
import { FirebaseError, getApp, type FirebaseApp } from "./app.ts";
import { abrirDocumento, CAMPOS, erroDoServidor, Escutas, type Documento, type Mudanca } from "./escuta.ts";
import { dentro, itens, objeto, pedir, pedirUmaVez, texto, type Resposta } from "./pedir.ts";
import { codificar, comparar, decodificarCampo, decodificarCampos, Endereco, escapar, recolher, type Coleta, type DocumentData } from "./valores.ts";

export { arrayRemove, arrayUnion, deleteField, FieldValue, GeoPoint, increment, serverTimestamp, Timestamp, type DocumentData } from "./valores.ts";
export { FirebaseError as FirestoreError } from "./app.ts";

export type Unsubscribe = () => void;
export type WhereFilterOp = "<" | "<=" | "==" | "!=" | ">=" | ">" | "array-contains" | "in" | "array-contains-any" | "not-in";
export type OrderByDirection = "asc" | "desc";

export class Firestore {
  /** Uso interno da biblioteca. */
  servidor = "https://firestore.googleapis.com";
  readonly banco: string;
  readonly escutas: Escutas;
  /** Uso interno: as referências lidas de campos. Milhares de documentos apontam para a mesma empresa e as mesmas categorias. */
  readonly apontadas = new Map<string, DocumentReference>();

  constructor(readonly app: FirebaseApp) {
    this.banco = `projects/${app.options.projectId ?? ""}/databases/(default)`;
    this.escutas = new Escutas(app, this.banco, () => this.servidor);
  }

  /** `repete`: se a conexão se perde sem resposta, o mesmo pedido pode chegar duas vezes ao servidor. */
  async pedir(metodo: "GET" | "POST", caminho: string, corpo: Json, repete = true): Promise<Resposta> {
    const cabecalhos: Par[] = [["Content-Type", "application/json"]], chave = this.app.options.apiKey, credencial = this.app.credencial;
    const token = credencial === null ? null : await credencial.token(false);
    if (token !== null) cabecalhos.push(["Authorization", `Bearer ${token}`]);
    if (chave !== undefined && chave !== "") cabecalhos.push(["x-goog-api-key", chave]);
    try {
      const url = `${this.servidor}/v1/${this.banco}/${caminho}`, texto = corpo === null ? null : escreverJson(corpo);
      return await (repete ? pedir(metodo, url, cabecalhos, texto, CAMPOS) : pedirUmaVez(metodo, url, cabecalhos, texto, CAMPOS));
    } catch (motivo) {
      throw new FirebaseError("unavailable", motivo instanceof Error ? motivo.message : "sem resposta");
    }
  }
}

const bancos = new Map<string, Firestore>();

export function getFirestore(app: FirebaseApp = getApp()): Firestore {
  const existente = bancos.get(app.name);
  if (existente !== undefined) return existente;
  const banco = new Firestore(app);
  bancos.set(app.name, banco);
  return banco;
}

export function connectFirestoreEmulator(firestore: Firestore, host: string, port: number): void {
  firestore.servidor = `http://${host}:${port}`;
}

// --- Endereços e consultas ---

/** O que se pode escutar: um documento ou uma consulta. `F` é a foto que chega. */
interface Escutavel<F> {
  readonly firestore: Firestore;
  alvo(): readonly [string, Json];
  foto(documentos: Map<string, Documento>, mudancas: readonly Mudanca[]): F;
}

export class DocumentReference extends Endereco implements Escutavel<DocumentSnapshot> {
  readonly type = "document";
  constructor(readonly firestore: Firestore, readonly path: string) {
    super(`${firestore.banco}/documents/${path}`);
  }

  get id(): string { return this.path.slice(this.path.lastIndexOf("/") + 1); }
  alvo(): readonly [string, Json] { return ["documents", objeto([["documents", [this.nome]]])]; }
  foto(documentos: Map<string, Documento>, _mudancas: readonly Mudanca[]): DocumentSnapshot {
    return new DocumentSnapshot(this, documentos.get(this.nome) ?? null);
  }
}

interface Ordem {
  readonly campo: string;
  readonly descendo: boolean;
}

/** As partes de uma consulta. Cada `where`, `orderBy` ou `limit` devolve outras, sem mudar as de antes. */
interface Partes {
  readonly filtros: readonly Json[];
  /** Campos com desigualdade: o servidor ordena por eles quando a consulta não diz a ordem. */
  readonly desiguais: readonly string[];
  readonly ordens: readonly Ordem[];
  readonly limite: number;
}
const VAZIAS: Partes = { filtros: [], desiguais: [], ordens: [], limite: 0 };

export class Query implements Escutavel<QuerySnapshot> {
  /** `caminho`: da coleção, a partir da raiz. */
  constructor(readonly firestore: Firestore, readonly caminho: string, readonly partes: Partes) {}

  ordens(): Ordem[] {
    const ordens = [...this.partes.ordens];
    for (const nome of this.partes.desiguais) if (!ordens.some((o) => o.campo === nome)) ordens.push({ campo: nome, descendo: ordens.at(-1)?.descendo ?? false });
    ordens.push({ campo: "__name__", descendo: ordens.at(-1)?.descendo ?? false });
    return ordens;
  }

  /** `parent` e `structuredQuery`, como `runQuery` e a escuta pedem. */
  consulta(): { readonly pai: string; readonly corpo: Json } {
    const barra = this.caminho.lastIndexOf("/"), { filtros, limite } = this.partes, [primeiro] = filtros;
    const corpo: [string, Json][] = [["from", [objeto([["collectionId", this.caminho.slice(barra + 1)]])]]];
    if (primeiro !== undefined) corpo.push(["where", filtros.length === 1 ? primeiro : objeto([["compositeFilter", objeto([["op", "AND"], ["filters", [...filtros]]])]])]);
    corpo.push(["orderBy", this.ordens().map((o) => objeto([["field", noCampo(o.campo)], ["direction", o.descendo ? "DESCENDING" : "ASCENDING"]]))]);
    if (limite > 0) corpo.push(["limit", limite]);
    return { pai: `${this.firestore.banco}/documents${barra < 0 ? "" : "/" + this.caminho.slice(0, barra)}`, corpo: objeto(corpo) };
  }

  alvo(): readonly [string, Json] {
    const { pai, corpo } = this.consulta();
    return ["query", objeto([["parent", pai], ["structuredQuery", corpo]])];
  }

  foto(documentos: Map<string, Documento>, mudancas: readonly Mudanca[]): QuerySnapshot {
    return new QuerySnapshot(this, [...documentos.values()], mudancas);
  }
}

export class CollectionReference extends Query {
  readonly type = "collection";
  constructor(firestore: Firestore, readonly path: string) { super(firestore, path, VAZIAS); }
  get id(): string { return this.path.slice(this.path.lastIndexOf("/") + 1); }
}

function caminhoDe(partes: readonly string[], par: boolean, funcao: string): string {
  const nomes = partes.join("/").split("/").filter((nome) => nome !== "");
  if (nomes.length === 0 || (nomes.length % 2 === 0) !== par) {
    throw new FirebaseError("invalid-argument", `${funcao}(): "${nomes.join("/")}" tem ${nomes.length} partes, e ${par ? "um documento tem número par" : "uma coleção tem número ímpar"}.`);
  }
  return nomes.join("/");
}

/** Sem `path`, um documento novo da coleção, com id sorteado como no SDK oficial: 20 letras e números. */
export function doc(origem: Firestore | CollectionReference, path = "", ...pathSegments: string[]): DocumentReference {
  if (origem instanceof Firestore) return new DocumentReference(origem, caminhoDe([path, ...pathSegments], true, "doc"));
  if (path === "") return new DocumentReference(origem.firestore, `${origem.path}/${sortearId()}`);
  return new DocumentReference(origem.firestore, caminhoDe([origem.path, path, ...pathSegments], true, "doc"));
}

function sortearId(): string {
  const letras = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  while (id.length < 20) for (const byte of nativo.aleatorio.bytes(20)) if (byte < 248 && id.length < 20) id += letras.charAt(byte % 62);
  return id;
}

export function collection(origem: Firestore | DocumentReference, path: string, ...pathSegments: string[]): CollectionReference {
  if (origem instanceof Firestore) return new CollectionReference(origem, caminhoDe([path, ...pathSegments], false, "collection"));
  return new CollectionReference(origem.firestore, caminhoDe([origem.path, path, ...pathSegments], false, "collection"));
}

export class QueryConstraint {
  constructor(readonly type: "where" | "orderBy" | "limit", readonly aplicar: (partes: Partes) => Partes) {}
}

export function query(query: Query, ...queryConstraints: QueryConstraint[]): Query {
  let partes = query.partes;
  for (const parte of queryConstraints) partes = parte.aplicar(partes);
  return new Query(query.firestore, query.caminho, partes);
}

function operador(op: WhereFilterOp): string {
  switch (op) {
    case "<": return "LESS_THAN";
    case "<=": return "LESS_THAN_OR_EQUAL";
    case "==": return "EQUAL";
    case "!=": return "NOT_EQUAL";
    case ">=": return "GREATER_THAN_OR_EQUAL";
    case ">": return "GREATER_THAN";
    case "array-contains": return "ARRAY_CONTAINS";
    case "in": return "IN";
    case "array-contains-any": return "ARRAY_CONTAINS_ANY";
    case "not-in": return "NOT_IN";
  }
}

export function where(fieldPath: string, opStr: WhereFilterOp, value: unknown): QueryConstraint {
  const nulo = value === null && (opStr === "==" || opStr === "!="), desigual = opStr === "<" || opStr === "<=" || opStr === ">" || opStr === ">=" || opStr === "!=" || opStr === "not-in";
  const filtro = nulo
    ? objeto([["unaryFilter", objeto([["field", noCampo(fieldPath)], ["op", opStr === "==" ? "IS_NULL" : "IS_NOT_NULL"]])]])
    : objeto([["fieldFilter", objeto([["field", noCampo(fieldPath)], ["op", operador(opStr)], ["value", codificar(value, fieldPath)]])]]);
  return new QueryConstraint("where", (partes) => ({ ...partes, filtros: [...partes.filtros, filtro], desiguais: desigual && !partes.desiguais.includes(fieldPath) ? [...partes.desiguais, fieldPath] : partes.desiguais }));
}

export function orderBy(fieldPath: string, directionStr: OrderByDirection = "asc"): QueryConstraint {
  return new QueryConstraint("orderBy", (partes) => ({ ...partes, ordens: [...partes.ordens, { campo: fieldPath, descendo: directionStr === "desc" }] }));
}

export function limit(limit: number): QueryConstraint {
  return new QueryConstraint("limit", (partes) => ({ ...partes, limite: limit }));
}

function noCampo(caminho: string): Json {
  return objeto([["fieldPath", caminho.split(".").map((nome) => escapar(nome)).join(".")]]);
}

// --- Fotos ---

function abrirReferencia(firestore: Firestore): (nome: string) => DocumentReference {
  return (nome) => new DocumentReference(firestore, nome.slice(nome.indexOf("/documents/") + "/documents/".length));
}

/** A de um campo: a que outro documento já trouxe, se ainda está entre as últimas. */
function apontar(firestore: Firestore): (nome: string) => DocumentReference {
  const { apontadas } = firestore, abrir = abrirReferencia(firestore);
  return (nome) => {
    const pronta = apontadas.get(nome);
    if (pronta !== undefined) return pronta;
    if (apontadas.size >= APONTADAS) apontadas.clear();
    const nova = abrir(nome);
    apontadas.set(nome, nova);
    return nova;
  };
}
const APONTADAS = 1024;

export class DocumentSnapshot {
  constructor(readonly ref: DocumentReference, protected readonly documento: Documento | null) {}
  get id(): string { return this.ref.id; }
  exists(): boolean { return this.documento !== null; }
  data(): DocumentData | undefined {
    return this.documento === null ? undefined : decodificarCampos(this.documento.campos, apontar(this.ref.firestore));
  }
  /** Um campo só, sem montar o documento inteiro. "a.b" entra no mapa `a`. */
  get(fieldPath: string): unknown {
    return this.documento === null ? undefined : decodificarCampo(this.documento.campos, fieldPath.split("."), apontar(this.ref.firestore));
  }
}

export class QueryDocumentSnapshot extends DocumentSnapshot {
  override data(): DocumentData { return super.data() ?? {}; }
}

export interface DocumentChange {
  readonly type: "added" | "modified" | "removed";
  readonly doc: QueryDocumentSnapshot;
}

export class QuerySnapshot {
  private ordenados: QueryDocumentSnapshot[] | null = null;
  constructor(readonly query: Query, private readonly documentos: readonly Documento[], private readonly mudancas: readonly Mudanca[]) {}

  get size(): number { return this.documentos.length; }
  get empty(): boolean { return this.documentos.length === 0; }

  /** Na ordem da consulta. Ordena na primeira leitura: quem só usa `docChanges()` não paga. */
  get docs(): QueryDocumentSnapshot[] {
    const prontos = this.ordenados;
    if (prontos !== null) return prontos;
    const ordens = this.query.ordens(), porValor = ordens.slice(0, -1), descendo = ordens.at(-1)?.descendo === true;
    const linhas = this.documentos.map((documento) => {
      const doc = this.abrir(documento);
      return { doc, chaves: porValor.map((o) => doc.get(o.campo)) };
    });
    linhas.sort((a, b) => {
      for (let i = 0; i < porValor.length; i++) {
        const c = comparar(a.chaves[i], b.chaves[i]);
        if (c !== 0) return porValor[i]?.descendo === true ? -c : c;
      }
      const c = a.doc.ref.path < b.doc.ref.path ? -1 : a.doc.ref.path > b.doc.ref.path ? 1 : 0;
      return descendo ? -c : c;
    });
    const docs = linhas.map((linha) => linha.doc);
    this.ordenados = docs;
    return docs;
  }

  forEach(callback: (doc: QueryDocumentSnapshot) => void): void {
    for (const doc of this.docs) callback(doc);
  }

  /** O que mudou desde a foto anterior desta escuta; na primeira, tudo é "added". */
  docChanges(): DocumentChange[] {
    return this.mudancas.map((m) => ({ type: m.tipo, doc: this.abrir(m.documento) }));
  }

  private abrir(documento: Documento): QueryDocumentSnapshot {
    return new QueryDocumentSnapshot(abrirReferencia(this.query.firestore)(documento.nome), documento);
  }
}

// --- Ler, escutar e gravar ---

async function ler(reference: DocumentReference): Promise<Documento | null> {
  const r = await reference.firestore.pedir("GET", `documents/${reference.path.split("/").map((parte) => encodeURIComponent(parte)).join("/")}`, null);
  if (r.status === 200) return abrirDocumento(r.corpo);
  const erro = erroDoServidor(campo(r.corpo, "error"), "unknown");
  if (erro.code === "not-found") return null;
  throw erro;
}

export async function getDoc(reference: DocumentReference): Promise<DocumentSnapshot> {
  return new DocumentSnapshot(reference, await ler(reference));
}

export async function getDocs(query: Query): Promise<QuerySnapshot> {
  const { pai, corpo } = query.consulta();
  const r = await query.firestore.pedir("POST", `${pai.slice(query.firestore.banco.length + 1)}:runQuery`, objeto([["structuredQuery", corpo]]));
  if (r.status !== 200) throw erroDoServidor(campo(itens(r.corpo)[0], "error") ?? campo(r.corpo, "error"), "unknown");
  const documentos: Documento[] = [];
  for (const linha of itens(r.corpo)) {
    const documento = campo(linha, "document");
    if (documento !== undefined) documentos.push(abrirDocumento(documento));
  }
  return new QuerySnapshot(query, documentos, documentos.map((documento) => ({ tipo: "added", documento })));
}

/** Chama com a foto de agora e a cada mudança. Uma queda de conexão não chama `onError`: a escuta volta sozinha. */
export function onSnapshot<F>(reference: Escutavel<F>, onNext: (snapshot: F) => void, onError: (error: FirebaseError) => void = () => {}): Unsubscribe {
  return reference.firestore.escutas.ouvir(reference.alvo(), (documentos, mudancas) => onNext(reference.foto(documentos, mudancas)), onError);
}

export interface SetOptions {
  readonly merge?: boolean;
}

/** Uma gravação em partes. `tocados`: os campos do primeiro nível que têm valor, para a máscara de `updateDoc`. */
interface Campos extends Coleta {
  readonly valores: Map<string, Json>;
  readonly tocados: Json[];
}

function separar(dados: DocumentData, comPontos: boolean): Campos {
  const campos: Campos = { valores: new Map<string, Json>(), tocados: [], folhas: [], calculados: [], apagados: [], soma: false };
  for (const [nome, valor] of Object.entries(dados)) {
    const partes = comPontos ? nome.split(".") : [nome], caminho = partes.map((parte) => escapar(parte)).join("."), antes = campos.apagados.length;
    const pronto = recolher(valor, caminho, campos);
    if (pronto === undefined) continue;
    if (comPontos && campos.apagados.length > antes) throw new FirebaseError("invalid-argument", `Em updateDoc(), deleteField() dentro de um mapa não vale: use "a.b" (campo ${caminho}).`);
    campos.tocados.push(caminho);
    colocar(campos.valores, partes, pronto);
  }
  return campos;
}

/** Põe o valor em `a.b.c`, criando os mapas do caminho. */
function colocar(campos: Map<string, Json>, partes: readonly string[], valor: Json): void {
  let atual = campos;
  for (const nome of partes.slice(0, -1)) {
    const existente = dentro(atual.get(nome), "mapValue", "fields");
    if (existente !== undefined && existente !== null && typeof existente === "object" && !Array.isArray(existente)) {
      atual = existente;
      continue;
    }
    const novo = new Map<string, Json>();
    atual.set(nome, objeto([["mapValue", objeto([["fields", novo]])]]));
    atual = novo;
  }
  atual.set(partes.at(-1) ?? "", valor);
}

/** Uma escrita do `commit`. `repete`: chegar duas vezes ao servidor dá no mesmo que uma. */
interface Escrita {
  readonly corpo: Json;
  readonly repete: boolean;
  /** Só vale num documento que ainda não existe: numa repetição, o `commit` inteiro é recusado. */
  readonly criadora: boolean;
}

const EXISTE: Json = objeto([["exists", true]]), NAO_EXISTE: Json = objeto([["exists", false]]);

function escrita(reference: DocumentReference, campos: Campos, mascara: Json[] | null, condicao: Json | null): Escrita {
  const partes: [string, Json][] = [["update", objeto([["name", reference.nome], ["fields", campos.valores]])]];
  if (mascara !== null) partes.push(["updateMask", objeto([["fieldPaths", mascara]])]);
  if (campos.calculados.length > 0) partes.push(["updateTransforms", campos.calculados]);
  if (condicao !== null) partes.push(["currentDocument", condicao]);
  return { corpo: objeto(partes), repete: !campos.soma, criadora: campo(condicao ?? undefined, "exists") === false };
}

function escritaDeSet(reference: DocumentReference, data: DocumentData, options: SetOptions, condicao: Json | null): Escrita {
  const campos = separar(data, false);
  if (options.merge !== true) {
    if (campos.apagados.length > 0) throw new FirebaseError("invalid-argument", "deleteField() só vale em updateDoc() e em setDoc() com { merge: true }.");
    return escrita(reference, campos, null, condicao);
  }
  // Com `merge`, um mapa não troca o que está lá: só os campos de dentro que vieram
  return escrita(reference, campos, [...campos.folhas, ...campos.apagados], condicao);
}

/** "a.b" muda só `b` dentro de `a`. */
function escritaDeUpdate(reference: DocumentReference, data: DocumentData, condicao: Json): Escrita {
  const campos = separar(data, true);
  return escrita(reference, campos, [...campos.tocados, ...campos.apagados], condicao);
}

function escritaDeDelete(reference: DocumentReference, condicao: Json | null): Escrita {
  const partes: [string, Json][] = [["delete", reference.nome]];
  if (condicao !== null) partes.push(["currentDocument", condicao]);
  return { corpo: objeto(partes), repete: true, criadora: false };
}

/** Tudo ou nada. Uma soma sem nada que a impeça de valer duas vezes não se repete: conexão perdida vira `unavailable`. */
async function confirmar(firestore: Firestore, escritas: readonly Escrita[], conferencias: readonly Json[] = []): Promise<void> {
  if (escritas.length === 0 && conferencias.length === 0) return;
  const repete = escritas.every((e) => e.repete) || escritas.some((e) => e.criadora);
  const r = await firestore.pedir("POST", "documents:commit", objeto([["writes", [...escritas.map((e) => e.corpo), ...conferencias]]]), repete);
  if (r.status !== 200) throw erroDoServidor(campo(r.corpo, "error"), "unknown");
}

export async function setDoc(reference: DocumentReference, data: DocumentData, options: SetOptions = {}): Promise<void> {
  await confirmar(reference.firestore, [escritaDeSet(reference, data, options, null)]);
}

/** O documento precisa existir. */
export async function updateDoc(reference: DocumentReference, data: DocumentData): Promise<void> {
  await confirmar(reference.firestore, [escritaDeUpdate(reference, data, EXISTE)]);
}

/** Apagar o que não existe não é erro. */
export async function deleteDoc(reference: DocumentReference): Promise<void> {
  await confirmar(reference.firestore, [escritaDeDelete(reference, null)]);
}

export async function addDoc(reference: CollectionReference, data: DocumentData): Promise<DocumentReference> {
  const novo = doc(reference);
  try {
    await confirmar(novo.firestore, [escritaDeSet(novo, data, {}, NAO_EXISTE)]);
  } catch (motivo) {
    // Id sorteado que "já existe" é o nosso: a gravação chegou, a resposta é que se perdeu, e o pedido se repetiu.
    if (!(motivo instanceof FirebaseError) || motivo.code !== "already-exists") throw motivo;
  }
  return novo;
}

// --- Várias gravações de uma vez ---

/** Até 500 gravações que valem todas ou nenhuma. */
export class WriteBatch {
  private readonly escritas: Escrita[] = [];
  private confirmado = false;
  constructor(private readonly firestore: Firestore) {}

  set(documentRef: DocumentReference, data: DocumentData, options: SetOptions = {}): WriteBatch { return this.juntar(escritaDeSet(documentRef, data, options, null)); }
  update(documentRef: DocumentReference, data: DocumentData): WriteBatch { return this.juntar(escritaDeUpdate(documentRef, data, EXISTE)); }
  delete(documentRef: DocumentReference): WriteBatch { return this.juntar(escritaDeDelete(documentRef, null)); }

  async commit(): Promise<void> {
    this.conferir();
    this.confirmado = true;
    await confirmar(this.firestore, this.escritas);
  }

  private juntar(nova: Escrita): WriteBatch {
    this.conferir();
    this.escritas.push(nova);
    return this;
  }
  private conferir(): void {
    if (this.confirmado) throw new FirebaseError("failed-precondition", "O lote não pode mais ser usado depois de commit().");
  }
}

export function writeBatch(firestore: Firestore): WriteBatch {
  return new WriteBatch(firestore);
}

/** Lê, e grava só se nada do que leu mudou. Toda leitura vem antes da primeira gravação. */
export class Transaction {
  private readonly escritas: Escrita[] = [];
  /** De cada documento lido: a condição para o que se decidiu com ele ainda valer. */
  private readonly lidos = new Map<string, Json>();
  private readonly gravados: string[] = [];
  constructor(private readonly firestore: Firestore) {}

  async get(documentRef: DocumentReference): Promise<DocumentSnapshot> {
    if (this.escritas.length > 0) throw new FirebaseError("invalid-argument", "Numa transação, toda leitura vem antes da primeira gravação.");
    const documento = await ler(documentRef), instante = documento?.instante ?? "";
    const condicao = documento === null ? NAO_EXISTE : objeto([["updateTime", instante]]), antes = this.lidos.get(documentRef.nome);
    if (antes !== undefined && texto(campo(antes, "updateTime")) !== instante) throw new FirebaseError("aborted", "O documento mudou entre duas leituras.");
    this.lidos.set(documentRef.nome, condicao);
    return new DocumentSnapshot(documentRef, documento);
  }

  set(documentRef: DocumentReference, data: DocumentData, options: SetOptions = {}): Transaction {
    return this.juntar(documentRef, escritaDeSet(documentRef, data, options, this.condicao(documentRef)));
  }
  update(documentRef: DocumentReference, data: DocumentData): Transaction {
    const condicao = this.condicao(documentRef) ?? EXISTE;
    if (condicao === NAO_EXISTE) throw new FirebaseError("invalid-argument", "Não dá para mudar um documento que não existe.");
    return this.juntar(documentRef, escritaDeUpdate(documentRef, data, condicao));
  }
  delete(documentRef: DocumentReference): Transaction {
    return this.juntar(documentRef, escritaDeDelete(documentRef, this.condicao(documentRef)));
  }

  /** Uso de `runTransaction`. O que foi lido e não gravado também não pode ter mudado. */
  async confirmar(): Promise<void> {
    const conferencias: Json[] = [];
    this.lidos.forEach((condicao, nome) => { if (!this.gravados.includes(nome)) conferencias.push(objeto([["verify", nome], ["currentDocument", condicao]])); });
    await confirmar(this.firestore, this.escritas, conferencias);
  }

  /** Só a primeira gravação do documento leva a condição: a segunda já vê a primeira. */
  private condicao(documentRef: DocumentReference): Json | null {
    return this.gravados.includes(documentRef.nome) ? null : this.lidos.get(documentRef.nome) ?? null;
  }
  private juntar(documentRef: DocumentReference, nova: Escrita): Transaction {
    this.escritas.push(nova);
    if (!this.gravados.includes(documentRef.nome)) this.gravados.push(documentRef.nome);
    return this;
  }
}

export interface TransactionOptions {
  /** Quantas vezes tentar; 5 se não vier. */
  readonly maxAttempts?: number;
}

/**
 * Roda `updateFunction` de novo, relendo, quando outro gravou no meio. Ela pode rodar mais de uma vez: não mexa na tela dentro dela. Sem conexão não insiste.
 */
export async function runTransaction<T>(firestore: Firestore, updateFunction: (transaction: Transaction) => Promise<T>, options: TransactionOptions = {}): Promise<T> {
  const vezes = options.maxAttempts ?? 5;
  if (vezes < 1) throw new FirebaseError("invalid-argument", "maxAttempts precisa ser pelo menos 1.");
  for (let vez = 1; ; vez++) {
    const transacao = new Transaction(firestore);
    try {
      const resultado = await updateFunction(transacao);
      await transacao.confirmar();
      return resultado;
    } catch (motivo) {
      if (vez >= vezes || !(motivo instanceof FirebaseError) || !["aborted", "failed-precondition", "already-exists"].includes(motivo.code)) throw motivo;
    }
    // Espera sorteada: dois aparelhos que se cruzaram não voltam juntos
    const espera = (0.5 + Math.random()) * 100 * vez;
    await new Promise<void>((pronto) => { nativo.relogio.agendar(espera, () => pronto()); });
  }
}
