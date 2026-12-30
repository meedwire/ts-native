// `firebase/database` (Realtime Database) para o ts-native: os nomes e assinaturas oficiais do que a camada leve cobre (README.md).
// Que escuta vai ao servidor e em que ordem saem os avisos seguem o SDK oficial (packages/database/src/core, Apache 2.0).
import "native:string";
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
import { campo, escreverJson, type Json } from "../nucleo/json.ts";
import { nativo } from "../plataformas/nativo.ts";
import { FirebaseError, getApp, type FirebaseApp } from "./app.ts";
import { Filtro, iguais, No, ordemDe, partir, plantar, POR_CHAVE, POR_PRIORIDADE, POR_VALOR, PRIMEIRO_NOME, ULTIMO_NOME, VAZIO, type Filho, type Ponta } from "./arvore.ts";
import { Canal, type DonoDoCanal, type NaQueda, type Servidor } from "./canal.ts";
import { itens, objeto, texto } from "./pedir.ts";

const TENTATIVAS = 25;
const TUDO = new Filtro(POR_PRIORIDADE, null, null, 0, false, escreverJson);

function invalido(mensagem: string): FirebaseError {
  return new FirebaseError("database/invalid-argument", `Firebase Database: ${mensagem} (database/invalid-argument).`);
}

// --- Quem escuta ---

type Evento = "entrou" | "mudou" | "moveu" | "saiu" | "valor";

interface Ouvinte {
  readonly evento: Evento;
  readonly avisar: (foto: DataSnapshot, antes: string | null) => void;
  readonly falhar: ((erro: Error) => unknown) | null;
  vivo: boolean;
}

/** Uma escuta no servidor. Sem filtro, serve a tudo o que está do caminho dela para baixo; com filtro, só à consulta igual, e o servidor a reconhece pela `marca`. */
class Escuta {
  no = VAZIO;
  /** O servidor já mandou tudo. */
  completa = false;
  /** O servidor manda a pasta toda, e a consulta é feita só aqui: é assim sem índice nas regras. Até a resposta dizer, não se joga nada fora. */
  inteira = true;
  constructor(readonly caminho: readonly string[], readonly filtro: Filtro, readonly marca: number) {}
}

/** Uma consulta que o app ouve, com o que ele já viu. */
class Vista {
  readonly ouvintes: Ouvinte[] = [];
  no: No | null = null;
  origem: No | null = null;
  constructor(readonly db: Database, readonly caminho: readonly string[], readonly filtro: Filtro, public fonte: Escuta) {}

  /** O que mudou, na ordem do oficial: quem saiu, entrou, mudou de lugar, mudou; por fim, o valor. */
  avisos(antes: No | null, novo: No, ouvintes: readonly Ouvinte[]): (() => void)[] {
    const lista: (() => void)[] = [], { indice } = this.filtro, ordem = ordemDe(indice), ref = new DatabaseReference(this.db, this.caminho);
    const avisar = (evento: Evento, foto: DataSnapshot, anterior: string | null): void => {
      for (const ouvinte of ouvintes) if (ouvinte.evento === evento) lista.push(() => { if (ouvinte.vivo) ouvinte.avisar(foto, anterior); });
    };
    if (ouvintes.some((ouvinte) => ouvinte.evento !== "valor")) {
      const velhos = (antes ?? VAZIO).filhos, saiu: Filho[] = [], entrou: Filho[] = [], moveu: Filho[] = [], mudou: Filho[] = [];
      velhos.forEach((filho, nome) => { if (!novo.filhos.has(nome)) saiu.push([nome, filho]); });
      novo.filhos.forEach((filho, nome) => {
        const velho = velhos.get(nome);
        if (velho === undefined) entrou.push([nome, filho]);
        else if (!iguais(velho, filho)) {
          mudou.push([nome, filho]);
          if (indice === POR_VALOR || ordem([nome, velho], [nome, filho]) !== 0) moveu.push([nome, filho]);
        }
      });
      const anteriores = new Map<string, string>();
      if (entrou.length + mudou.length > 0) {
        let ultimo = "";
        for (const [nome] of novo.ordenados(indice)) { if (ultimo !== "") anteriores.set(nome, ultimo); ultimo = nome; }
      }
      const passar = (evento: Evento, filhos: Filho[]): void => {
        filhos.sort((a, b) => ordem(a, b));
        for (const [nome, filho] of filhos) avisar(evento, new DataSnapshot(ref.filho([nome]), filho, indice), evento === "saiu" ? null : anteriores.get(nome) ?? null);
      };
      passar("saiu", saiu);
      passar("entrou", entrou);
      passar("moveu", moveu);
      passar("mudou", mudou);
    }
    avisar("valor", new DataSnapshot(ref, novo, indice), null);
    return lista;
  }
}

function entregar(avisos: readonly (() => void)[]): void {
  for (const avisar of avisos) {
    try {
      avisar();
    } catch (erro) {
      // Um erro do app não pode calar os outros ouvintes: ele aparece logo depois, como no oficial
      nativo.relogio.agendar(0, () => { throw erro; });
    }
  }
}

function comeca(caminho: readonly string[], com: readonly string[]): boolean {
  return com.length <= caminho.length && com.every((nome, i) => nome === caminho[i]);
}
const porExtenso = (caminho: readonly string[]): string => "/" + caminho.join("/");

function motivoDe(estado: string): string {
  if (estado === "permission_denied") return "Client doesn't have permission to access the desired data.";
  if (estado === "too_big") return "The data requested exceeds the maximum size that can be accessed with a single request.";
  return estado === "unavailable" ? "The service is unavailable" : "Unknown Error";
}

/** Uma soma repetida valeria duas vezes. */
function temSoma(valor: Json): boolean {
  if (valor === null || typeof valor !== "object") return false;
  if (Array.isArray(valor)) return valor.some((item) => temSoma(item));
  if (campo(valor.get(".sv"), "increment") !== undefined) return true;
  let tem = false;
  valor.forEach((item) => { tem ||= temSoma(item); });
  return tem;
}

export class Database implements DonoDoCanal {
  readonly type = "database";
  private readonly canal: Canal;
  private readonly escutas = new Set<Escuta>();
  private readonly vistas = new Map<string, Vista>();
  /** `.info`: o que se sabe da conexão, sem ir ao servidor. */
  private readonly info = new Escuta([".info"], TUDO, 0);
  private proximaMarca = 1;
  private readonly transacoes = new Map<string, Promise<void>>();
  private diferenca = 0;

  /** Uso de `getDatabase`. */
  constructor(readonly app: FirebaseApp, private servidor: Servidor) {
    this.canal = new Canal(app, servidor, this);
    this.info.no = plantar(objeto([["connected", false], ["serverTimeOffset", 0]]));
    this.info.completa = true;
    this.escutas.add(this.info);
  }

  /** Uso interno, como tudo daqui para baixo. */
  get endereco(): string { return `${this.servidor.seguro ? "https" : "http"}://${this.servidor.host}`; }
  get conexao(): Canal { return this.canal; }
  agora(): number { return nativo.relogio.agora() + this.diferenca; }
  emular(host: string): void {
    if (this.canal.foiUsado) throw invalido("chame connectDatabaseEmulator() antes de usar o banco");
    this.servidor = { seguro: false, host, banco: this.servidor.banco, emulador: true };
    this.canal.mudarServidor(this.servidor);
  }

  // --- Escutas ---

  ouvir(caminho: readonly string[], filtro: Filtro, ouvinte: Ouvinte): () => void {
    const chave = `${porExtenso(caminho)} ${filtro.id}`;
    let vista = this.vistas.get(chave);
    if (vista === undefined) {
      vista = new Vista(this, caminho, filtro, this.fonteDe(caminho, filtro, null));
      this.vistas.set(chave, vista);
      if (vista.fonte.completa) {
        vista.origem = vista.fonte.no.em(caminho.slice(vista.fonte.caminho.length));
        vista.no = filtro.janela(vista.origem);
      }
    }
    vista.ouvintes.push(ouvinte);
    if (vista.no !== null) entregar(vista.avisos(null, vista.no, [ouvinte]));
    const daqui = vista;
    return () => {
      if (!ouvinte.vivo) return;
      ouvinte.vivo = false;
      daqui.ouvintes.splice(daqui.ouvintes.indexOf(ouvinte), 1);
      if (daqui.ouvintes.length > 0) return;
      this.vistas.delete(chave);
      this.largar(daqui.fonte);
    };
  }

  private cobertura(caminho: readonly string[]): Escuta | null {
    for (const escuta of this.escutas) if (escuta.marca === 0 && comeca(caminho, escuta.caminho)) return escuta;
    return null;
  }

  /** Quem serve a esta consulta: a escuta sem filtro que já a cobre, ou uma nova, que fica no lugar das que estão abaixo dela. `antiga`: o que já se sabe. */
  private fonteDe(caminho: readonly string[], filtro: Filtro, antiga: Escuta | null): Escuta {
    const existente = this.cobertura(caminho);
    if (existente !== null) return existente;
    const nova = new Escuta(caminho, filtro.levaTudo ? TUDO : filtro, filtro.levaTudo ? 0 : this.proximaMarca++), trocadas: Escuta[] = [];
    if (antiga !== null && antiga.completa) {
      nova.no = filtro.janela(antiga.no.em(caminho.slice(antiga.caminho.length)));
      nova.completa = true;
    }
    if (filtro.levaTudo) for (const escuta of this.escutas) if (comeca(escuta.caminho, caminho)) trocadas.push(escuta);
    this.escutas.add(nova);
    this.canal.usar();
    if (this.canal.ligado) this.pedirEscuta(nova);
    for (const escuta of trocadas) {
      this.vistas.forEach((vista) => { if (vista.fonte === escuta) vista.fonte = nova; });
      this.dispensar(escuta);
    }
    return nova;
  }

  /** Ninguém mais ouve uma consulta desta escuta: ela continua se serve a outra. */
  private largar(escuta: Escuta): void {
    const orfas: Vista[] = [];
    this.vistas.forEach((vista) => { if (vista.fonte === escuta) orfas.push(vista); });
    if (escuta === this.info || orfas.some((vista) => vista.filtro.levaTudo && vista.caminho.length === escuta.caminho.length) || (escuta.marca > 0 && orfas.length > 0)) return;
    this.escutas.delete(escuta);
    this.realocar(orfas, escuta);
    this.dispensar(escuta);
  }

  private realocar(orfas: Vista[], antiga: Escuta | null): void {
    orfas.sort((a, b) => a.caminho.length - b.caminho.length || Number(b.filtro.levaTudo) - Number(a.filtro.levaTudo));
    for (const vista of orfas) vista.fonte = this.fonteDe(vista.caminho, vista.filtro, antiga);
  }

  private qual(escuta: Escuta): [string, Json][] {
    const campos: [string, Json][] = [["p", porExtenso(escuta.caminho)]];
    if (escuta.marca > 0) campos.push(["q", escuta.filtro.fio], ["t", escuta.marca]);
    return campos;
  }

  private dispensar(escuta: Escuta): void {
    this.escutas.delete(escuta);
    if (this.canal.ligado) this.canal.pedir("n", objeto(this.qual(escuta)), "escuta", () => {});
  }

  private pedirEscuta(escuta: Escuta): void {
    this.canal.pedir("q", objeto([...this.qual(escuta), ["h", escuta.completa ? escuta.no.resumo() : ""]]), "escuta", (estado, dado) => {
      if (!this.escutas.has(escuta)) return;
      if (estado !== "ok") { this.recusar(escuta, estado); return; }
      escuta.inteira = itens(campo(dado, "w")).some((aviso) => aviso === "no_index");
      if (!escuta.inteira) escuta.no = escuta.filtro.janela(escuta.no);
      else {
        console.warn(`Firebase Database: sem ".indexOn": "${escuta.filtro.indice}" em ${porExtenso(escuta.caminho)} nas regras, o servidor manda a pasta inteira e a consulta é feita aqui.`);
      }
      escuta.completa = true;
      this.atualizar(escuta);
    });
  }

  /** O servidor recusou, ou a pessoa perdeu o acesso: quem ouvia ali é avisado e sai; quem ouvia mais abaixo tenta por si. */
  private recusar(escuta: Escuta, estado: string): void {
    const caem: (() => void)[] = [], orfas: Vista[] = [];
    this.escutas.delete(escuta);
    for (const [chave, vista] of [...this.vistas]) {
      if (vista.fonte !== escuta) continue;
      if (vista.caminho.length > escuta.caminho.length) { orfas.push(vista); continue; }
      this.vistas.delete(chave);
      const erro = new FirebaseError(estado.toUpperCase(), `${estado} at ${porExtenso(vista.caminho)}: ${motivoDe(estado)}`);
      for (const ouvinte of vista.ouvintes) {
        ouvinte.vivo = false;
        const { falhar } = ouvinte;
        if (falhar !== null) caem.push(() => { falhar(erro); });
      }
    }
    this.realocar(orfas, null);
    entregar(caem);
  }

  private atualizar(escuta: Escuta): void {
    if (!escuta.completa) return;
    const avisos: (() => void)[] = [];
    this.vistas.forEach((vista) => {
      if (vista.fonte !== escuta) return;
      const origem = escuta.no.em(vista.caminho.slice(escuta.caminho.length)), antes = vista.no;
      if (antes !== null && origem === vista.origem) return;
      const novo = vista.filtro.janela(origem);
      vista.origem = origem;
      if (antes !== null && iguais(antes, novo)) return;
      vista.no = novo;
      for (const aviso of vista.avisos(antes, novo, [...vista.ouvintes])) avisos.push(aviso);
    });
    entregar(avisos);
  }

  // --- O que vem do canal ---

  ligou(diferenca: number): void {
    this.diferenca = diferenca;
    for (const escuta of this.escutas) {
      if (escuta === this.info) continue;
      if (!escuta.completa) escuta.no = VAZIO;
      escuta.inteira = true;
      this.pedirEscuta(escuta);
    }
    this.informar("serverTimeOffset", diferenca);
    this.informar("connected", true);
  }

  caiu(): void { this.informar("connected", false); }

  private informar(nome: string, valor: Json): void {
    this.info.no = this.info.no.com([nome], plantar(valor));
    this.atualizar(this.info);
  }

  chegou(acao: string, corpo: Json): void {
    const caminho = partir(texto(campo(corpo, "p"))), marca = campo(corpo, "t"), dado = campo(corpo, "d") ?? null;
    if (acao === "c") {
      const pedidas = itens(campo(corpo, "q")).map((q) => identidade(q)).filter((id) => id !== "{}");
      for (const escuta of [...this.escutas]) {
        if (escuta !== this.info && porExtenso(escuta.caminho) === porExtenso(caminho) && (pedidas.length === 0 ? escuta.marca === 0 : escuta.marca > 0 && pedidas.includes(escuta.filtro.id))) this.recusar(escuta, "permission_denied");
      }
      return;
    }
    if (acao !== "d" && acao !== "m") return;
    // Sem marca é da escuta sem filtro, ou de uma consulta que o servidor não sabe filtrar
    const servem = [...this.escutas].filter((escuta) => escuta !== this.info && (typeof marca === "number" ? escuta.marca === marca : comeca(caminho, escuta.caminho) && (escuta.marca === 0 || escuta.inteira)));
    for (const escuta of servem) {
      const dentro = caminho.slice(escuta.caminho.length);
      let { no } = escuta;
      if (acao === "d") no = no.com(dentro, plantar(dado));
      else if (dado !== null && typeof dado === "object" && !Array.isArray(dado)) dado.forEach((item, nome) => { no = no.com([...dentro, ...partir(nome)], plantar(item)); });
      // Quem sai da janela o servidor não diz: sai daqui também
      escuta.no = escuta.inteira ? no : escuta.filtro.janela(no);
      if (acao === "d" && dentro.length === 0) escuta.completa = true;
      this.atualizar(escuta);
    }
  }

  // --- Ler e gravar ---

  /** O que uma escuta já trouxe, ou `null`. */
  private conhecido(caminho: readonly string[], filtro: Filtro): No | null {
    const fonte = this.cobertura(caminho);
    if (fonte !== null && fonte.completa) return filtro.janela(fonte.no.em(caminho.slice(fonte.caminho.length)));
    return this.vistas.get(`${porExtenso(caminho)} ${filtro.id}`)?.no ?? null;
  }

  ler(caminho: readonly string[], filtro: Filtro): Promise<No> {
    const conhecido = this.conhecido(caminho, filtro);
    return conhecido !== null ? Promise.resolve(conhecido) : this.buscar(caminho, filtro);
  }

  private buscar(caminho: readonly string[], filtro: Filtro): Promise<No> {
    return new Promise<No>((resolver, rejeitar) => {
      this.canal.pedir("g", objeto([["p", porExtenso(caminho)], ["q", filtro.fio]]), "repete", (estado, dado) => {
        if (estado === "ok") resolver(plantar(dado));
        else rejeitar(new FirebaseError(estado.toUpperCase(), typeof dado === "string" && dado !== "" ? dado : estado));
      });
    });
  }

  /** `acao`: `p` troca, `m` junta, `o`, `om` e `oc` ficam para quando a conexão cair. */
  gravar(acao: string, caminho: readonly string[], dado: Json): Promise<void> {
    if (caminho[0] === ".info") throw invalido("não se grava em .info");
    const naQueda: NaQueda = !acao.startsWith("o") && temSoma(dado) ? "umaVez" : "repete";
    return new Promise<void>((resolver, rejeitar) => {
      this.canal.pedir(acao, objeto([["p", porExtenso(caminho)], ["d", dado]]), naQueda, (estado, motivo) => {
        const codigo = estado.toUpperCase();
        if (estado === "ok") resolver();
        else rejeitar(new FirebaseError(codigo, typeof motivo === "string" && motivo !== "" ? `${codigo}: ${motivo}` : codigo));
      });
    });
  }

  /** As do mesmo caminho vão uma depois da outra: juntas, só disputariam entre si. */
  transacionar(caminho: readonly string[], mudar: (atual: unknown) => unknown): Promise<[boolean, No]> {
    if (caminho[0] === ".info") throw invalido("não se grava em .info");
    const chave = porExtenso(caminho), anterior = this.transacoes.get(chave);
    const minha = anterior === undefined ? this.tentar(caminho, mudar) : anterior.then(() => this.tentar(caminho, mudar));
    const fim = minha.then(() => {}, () => {}).then(() => { if (this.transacoes.get(chave) === fim) this.transacoes.delete(chave); });
    this.transacoes.set(chave, fim);
    return minha;
  }

  private async tentar(caminho: readonly string[], mudar: (atual: unknown) => unknown): Promise<[boolean, No]> {
    // Quem não pode ler ainda pode gravar: parte do vazio, como o oficial, e o servidor decide
    let base = await this.ler(caminho, TUDO).catch(() => VAZIO);
    for (let vez = 0; vez < TENTATIVAS; vez++) {
      const devolvido = mudar(base.val());
      if (devolvido === undefined) return [false, base];
      const plantado = plantar(conferir(devolvido, "runTransaction")), novo = plantado.existe ? new No(plantado.valor, plantado.filhos, base.prioridade) : plantado, resumo = base.resumo();
      const estado = await new Promise<string>((resolver) => {
        this.canal.pedir("p", objeto([["p", porExtenso(caminho)], ["d", novo.json()], ["h", resumo]]), "umaVez", (e) => resolver(e));
      });
      if (estado === "ok") return [true, calcular(novo, base, this.agora())];
      if (estado !== "datastale") throw new FirebaseError(estado.toUpperCase(), estado);
      base = await this.buscar(caminho, TUDO);
    }
    throw new FirebaseError("MAXRETRY", "maxretry");
  }
}

/** Os campos de uma consulta em ordem, como no `id` de `Filtro`. */
function identidade(q: Json): string {
  if (q === null || typeof q !== "object" || Array.isArray(q)) return "{}";
  const campos: [string, Json][] = [];
  q.forEach((valor, nome) => { campos.push([nome, valor]); });
  campos.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return escreverJson(objeto(campos));
}

/** O que `serverTimestamp()` e `increment()` viraram no servidor, por conta daqui. */
function calcular(no: No, base: No, agora: number): No {
  const sv = campo(no.valor, ".sv"), soma = campo(sv, "increment");
  if (sv === "timestamp") return new No(agora, no.filhos, no.prioridade);
  if (typeof soma === "number") return new No(typeof base.valor === "number" ? base.valor + soma : soma, no.filhos, no.prioridade);
  let novo = no;
  no.filhos.forEach((filho, nome) => { novo = novo.com([nome], calcular(filho, base.em([nome]), agora)); });
  return novo;
}

// --- Valores do app ---

function serveDeNome(nome: string): boolean {
  if (nome === "") return false;
  for (let i = 0; i < nome.length; i++) {
    const c = nome.charCodeAt(i);
    if (c < 32 || c === 127 || c === 35 || c === 36 || c === 46 || c === 47 || c === 91 || c === 93) return false; // # $ . / [ ]
  }
  return true;
}

function conferirCaminho(caminho: string, onde: string): string[] {
  const partes = partir(caminho);
  if (caminho === "" || !partes.every((nome) => serveDeNome(nome))) throw invalido(`${onde}: o caminho "${caminho}" está vazio ou tem um de . # $ [ ]`);
  return partes;
}

function conferir(valor: unknown, onde: string): Json {
  if (valor === null || typeof valor === "string" || typeof valor === "boolean") return valor;
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) throw invalido(`${onde}: ${valor} não é um número que se grave`);
    return valor;
  }
  if (Array.isArray(valor)) {
    const lista: Json[] = [];
    for (let i = 0; i < valor.length; i++) lista.push(conferir(valor[i], `${onde}.${i}`));
    return lista;
  }
  if (typeof valor !== "object") throw invalido(`${onde}: ${typeof valor} não se grava`);
  const campos: [string, Json][] = [];
  for (const [nome, item] of Object.entries(valor)) {
    if (nome !== ".sv" && !serveDeNome(nome)) throw invalido(`${onde}: "${nome}" não serve de nome (vazio, ou com um de . # $ / [ ])`);
    campos.push([nome, conferir(item, `${onde}.${nome}`)]);
  }
  return objeto(campos);
}

/** O corpo de `update`: cada nome é um caminho, e um não pode estar dentro do outro. */
function conferirMudancas(valores: object, onde: string): Json {
  if (Array.isArray(valores)) throw invalido(`${onde}: espera um objeto com o que muda`);
  const campos: [string, Json][] = [], caminhos: string[] = [];
  for (const [nome, item] of Object.entries(valores)) {
    caminhos.push(porExtenso(conferirCaminho(nome, onde)) + "/");
    campos.push([nome, conferir(item, `${onde}.${nome}`)]);
  }
  caminhos.sort();
  caminhos.forEach((caminho, i) => { if (i > 0 && caminho.startsWith(caminhos[i - 1] ?? "")) throw invalido(`${onde}: ${caminhos[i - 1]} já inclui ${caminho}`); });
  return objeto(campos);
}

/** Um valor que o servidor calcula na hora de gravar. */
export function serverTimestamp(): object { return { ".sv": "timestamp" }; }
export function increment(delta: number): object { return { ".sv": { increment: delta } }; }

// --- Endereços e fotos ---

export class Query {
  constructor(private readonly db: Database, readonly caminho: readonly string[], readonly filtro: Filtro, readonly ordenada: boolean) {}
  /** Uso interno da biblioteca. */
  get banco(): Database { return this.db; }
  get key(): string | null { return this.caminho[this.caminho.length - 1] ?? null; }
  get ref(): DatabaseReference { return new DatabaseReference(this.db, this.caminho); }
  isEqual(other: Query | null): boolean {
    return other !== null && this.db === other.banco && porExtenso(this.caminho) === porExtenso(other.caminho) && this.filtro.id === other.filtro.id;
  }
  toString(): string { return this.db.endereco + "/" + this.caminho.map((nome) => encodeURIComponent(nome)).join("/"); }
  toJSON(): string { return this.toString(); }
}

export class DatabaseReference extends Query {
  constructor(db: Database, caminho: readonly string[]) { super(db, caminho, TUDO, false); }
  /** Uso interno da biblioteca. */
  filho(nomes: readonly string[]): DatabaseReference { return new DatabaseReference(this.banco, [...this.caminho, ...nomes]); }
  get parent(): DatabaseReference | null { return this.caminho.length === 0 ? null : new DatabaseReference(this.banco, this.caminho.slice(0, -1)); }
  get root(): DatabaseReference { return new DatabaseReference(this.banco, []); }
}

/** O que `push` devolve: um endereço que já se pode usar, e que se pode esperar até gravar. */
export class ThenableReference extends DatabaseReference {
  constructor(db: Database, caminho: readonly string[], private readonly gravada: Promise<DatabaseReference>) { super(db, caminho); }
  then<A = DatabaseReference, B = never>(pronto?: ((ref: DatabaseReference) => A | PromiseLike<A>) | null, falhou?: ((motivo: unknown) => B | PromiseLike<B>) | null): Promise<A | B> { return this.gravada.then(pronto, falhou); }
  catch<B = never>(falhou?: ((motivo: unknown) => B | PromiseLike<B>) | null): Promise<DatabaseReference | B> { return this.gravada.catch(falhou); }
}

export class DataSnapshot {
  constructor(readonly ref: DatabaseReference, private readonly no: No, private readonly indice: string) {}
  get key(): string | null { return this.ref.key; }
  /** Quantos filhos. */
  get size(): number { return this.no.filhos.size; }
  exists(): boolean { return this.no.existe; }
  val(): unknown { return this.no.val(); }
  child(path: string): DataSnapshot {
    const nomes = conferirCaminho(path, "child");
    return new DataSnapshot(this.ref.filho(nomes), this.no.em(nomes), POR_PRIORIDADE);
  }
  hasChild(path: string): boolean { return this.no.em(partir(path)).existe; }
  hasChildren(): boolean { return this.no.filhos.size > 0; }
  /** Na ordem da consulta. Devolver `true` para. */
  forEach(action: (child: IteratedDataSnapshot) => boolean | void): boolean {
    for (const [nome, filho] of this.no.ordenados(this.indice)) if (action(new IteratedDataSnapshot(this.ref, nome, filho)) === true) return true;
    return false;
  }
  toJSON(): unknown { return exportar(this.no); }
}

export class IteratedDataSnapshot extends DataSnapshot {
  constructor(pasta: DatabaseReference, private readonly nome: string, no: No) { super(pasta.filho([nome]), no, POR_PRIORIDADE); }
  override get key(): string { return this.nome; }
}

/** Como `val()`, sem transformar pasta em lista e com as prioridades. */
function exportar(no: No): unknown {
  const pares: [string, unknown][] = no.ordenados(POR_PRIORIDADE).map(([nome, filho]): [string, unknown] => [nome, exportar(filho)]);
  if (no.valor !== null && no.prioridade === null) return no.valor;
  if (no.valor !== null) pares.push([".value", no.valor]);
  if (no.prioridade !== null) pares.push([".priority", no.prioridade]);
  return pares.length === 0 ? null : Object.fromEntries(pares);
}

// --- O banco ---

const bancos = new Map<string, Database>();

function lerEndereco(url: string): Servidor {
  const partes = /^(https?|wss?):\/\/([^/?]+)[^?]*(?:\?(?:.*&)?ns=([^&]+))?/.exec(url), host = partes?.[2] ?? "", nomes = host.split(".");
  const banco = partes?.[3] ?? (nomes.length > 2 ? (nomes[0] ?? "").toLowerCase() : "");
  if (host === "" || banco === "") throw invalido(`"${url}" não é o endereço de um Realtime Database (https://<banco>.firebaseio.com)`);
  return { seguro: !host.includes(":") || url.startsWith("https") || url.startsWith("wss"), host, banco, emulador: false };
}

export function getDatabase(app: FirebaseApp = getApp(), url?: string): Database {
  const { databaseURL, projectId } = app.options, endereco = url ?? databaseURL ?? (projectId === undefined ? "" : `https://${projectId}-default-rtdb.firebaseio.com`);
  const chave = `${app.name} ${endereco}`, existente = bancos.get(chave);
  if (existente !== undefined) return existente;
  const banco = new Database(app, lerEndereco(endereco));
  bancos.set(chave, banco);
  return banco;
}

export function connectDatabaseEmulator(db: Database, host: string, port: number): void { db.emular(`${host}:${port}`); }
/** Fecha a conexão e não a refaz até `goOnline`. O que se gravar enquanto isso espera, só na memória. */
export function goOffline(db: Database): void { db.conexao.parar(); }
export function goOnline(db: Database): void { db.conexao.seguir(); }

export function ref(db: Database, path?: string): DatabaseReference {
  if (path === undefined || path === "/") return new DatabaseReference(db, []);
  const [primeiro = "", ...resto] = partir(path);
  if (primeiro !== ".info") return new DatabaseReference(db, conferirCaminho(path, "ref"));
  return new DatabaseReference(db, [".info", ...resto]);
}
export function child(parent: DatabaseReference, path: string): DatabaseReference { return parent.filho(conferirCaminho(path, "child")); }

export function get(query: Query): Promise<DataSnapshot> {
  return query.banco.ler(query.caminho, query.filtro).then((no) => new DataSnapshot(query.ref, no, query.filtro.indice));
}
export function set(ref: DatabaseReference, value: unknown): Promise<void> { return ref.banco.gravar("p", ref.caminho, conferir(value, "set")); }
export function remove(ref: DatabaseReference): Promise<void> { return ref.banco.gravar("p", ref.caminho, null); }
/** Troca só o que está em `values`, de uma vez; cada nome pode ser um caminho (`"a/b"`). */
export function update(ref: DatabaseReference, values: object): Promise<void> {
  const mudancas = conferirMudancas(values, "update");
  return Object.keys(values).length === 0 ? Promise.resolve() : ref.banco.gravar("m", ref.caminho, mudancas);
}

const LETRAS = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
let ultimoInstante = 0, sorteadas: number[] = [];

/** Um nome que ninguém mais sorteia e que põe quem vem depois, depois. */
function sortearNome(agora: number): string {
  if (agora !== ultimoInstante) sorteadas = [...nativo.aleatorio.bytes(12)].map((byte) => byte % 64);
  else {
    let i = 11;
    while (i > 0 && sorteadas[i] === 63) sorteadas[i--] = 0;
    sorteadas[i] = ((sorteadas[i] ?? 0) + 1) % 64;
  }
  ultimoInstante = agora;
  let nome = "";
  for (let i = 0, resto = agora; i < 8; i++, resto = Math.floor(resto / 64)) nome = LETRAS.charAt(resto % 64) + nome;
  return nome + sorteadas.map((n) => LETRAS.charAt(n)).join("");
}

export function push(parent: DatabaseReference, value?: unknown): ThenableReference {
  const { banco } = parent, nova = parent.filho([sortearNome(Math.floor(banco.agora()))]);
  return new ThenableReference(banco, nova.caminho, value === undefined || value === null ? Promise.resolve(nova) : set(nova, value).then(() => nova));
}

export interface TransactionResult {
  readonly committed: boolean;
  readonly snapshot: DataSnapshot;
}

/** `transactionUpdate` recebe o valor que está lá e devolve o novo, ou `undefined` para desistir. Pode ser chamada de novo se outra pessoa gravar no meio. */
export function runTransaction(ref: DatabaseReference, transactionUpdate: (currentData: unknown) => unknown): Promise<TransactionResult> {
  return ref.banco.transacionar(ref.caminho, transactionUpdate).then(([committed, no]) => ({ committed, snapshot: new DataSnapshot(ref, no, POR_PRIORIDADE) }));
}

/** O que o servidor grava sozinho quando esta conexão cair, mesmo que o app não consiga avisar. */
export class OnDisconnect {
  constructor(private readonly db: Database, private readonly caminho: readonly string[]) {}
  set(value: unknown): Promise<void> { return this.db.gravar("o", this.caminho, conferir(value, "onDisconnect.set")); }
  remove(): Promise<void> { return this.db.gravar("o", this.caminho, null); }
  update(values: object): Promise<void> {
    const mudancas = conferirMudancas(values, "onDisconnect.update");
    return Object.keys(values).length === 0 ? Promise.resolve() : this.db.gravar("om", this.caminho, mudancas);
  }
  /** Desiste do que foi pedido daqui para baixo. */
  cancel(): Promise<void> { return this.db.gravar("oc", this.caminho, null); }
}
export function onDisconnect(ref: DatabaseReference): OnDisconnect { return new OnDisconnect(ref.banco, ref.caminho); }

// --- Escutar ---

export type Unsubscribe = () => void;
export interface ListenOptions { readonly onlyOnce?: boolean }
type AoFalhar = (error: Error) => unknown;

function ouvir(query: Query, evento: Evento, avisar: (foto: DataSnapshot, antes: string | null) => unknown, terceiro?: AoFalhar | ListenOptions, quarto?: ListenOptions): Unsubscribe {
  const falhar = typeof terceiro === "function" ? terceiro : null, opcoes = typeof terceiro === "object" ? terceiro : quarto, umaVez = opcoes?.onlyOnce === true;
  let parar: Unsubscribe | null = null, chegou = false;
  parar = query.banco.ouvir(query.caminho, query.filtro, {
    evento, falhar, vivo: true,
    avisar(foto, antes) {
      if (umaVez && chegou) return;
      chegou = true;
      if (umaVez && parar !== null) parar();
      avisar(foto, antes);
    },
  });
  // O valor que já estava aqui chega antes de `parar` existir
  if (umaVez && chegou) parar();
  return parar;
}

type AoMudarFilho = (snapshot: DataSnapshot, previousChildName: string | null) => unknown;
export function onValue(query: Query, callback: (snapshot: DataSnapshot) => unknown, cancelCallbackOrListenOptions?: AoFalhar | ListenOptions, options?: ListenOptions): Unsubscribe {
  return ouvir(query, "valor", (foto) => callback(foto), cancelCallbackOrListenOptions, options);
}
export function onChildAdded(query: Query, callback: AoMudarFilho, cancelCallbackOrListenOptions?: AoFalhar | ListenOptions, options?: ListenOptions): Unsubscribe {
  return ouvir(query, "entrou", callback, cancelCallbackOrListenOptions, options);
}
export function onChildChanged(query: Query, callback: AoMudarFilho, cancelCallbackOrListenOptions?: AoFalhar | ListenOptions, options?: ListenOptions): Unsubscribe {
  return ouvir(query, "mudou", callback, cancelCallbackOrListenOptions, options);
}
export function onChildMoved(query: Query, callback: AoMudarFilho, cancelCallbackOrListenOptions?: AoFalhar | ListenOptions, options?: ListenOptions): Unsubscribe {
  return ouvir(query, "moveu", callback, cancelCallbackOrListenOptions, options);
}
export function onChildRemoved(query: Query, callback: (snapshot: DataSnapshot) => unknown, cancelCallbackOrListenOptions?: AoFalhar | ListenOptions, options?: ListenOptions): Unsubscribe {
  return ouvir(query, "saiu", (foto) => callback(foto), cancelCallbackOrListenOptions, options);
}

// --- Consultas ---

type Valor = number | string | boolean | null;

export class QueryConstraint {
  /** Uso de `query`. */
  constructor(readonly type: string, readonly aplicar: (q: Query) => Query) {}
}

export function query(query: Query, ...queryConstraints: QueryConstraint[]): Query {
  let q = query;
  for (const parte of queryConstraints) q = parte.aplicar(q);
  return q;
}

function refazer(q: Query, indice: string, inicio: Ponta | null, fim: Ponta | null, limite: number, doFim: boolean, ordenada: boolean): Query {
  for (const ponta of [inicio, fim]) {
    if (ponta === null || indice !== POR_CHAVE) continue;
    if (typeof ponta.valor !== "string" || (ponta.nome !== PRIMEIRO_NOME && ponta.nome !== ULTIMO_NOME)) throw invalido("com orderByKey(), startAt(), endAt() e equalTo() recebem um texto só");
  }
  // Por chave o nome é o próprio valor, e não vai repetido
  const semNome = (ponta: Ponta | null): Ponta | null => (ponta === null || indice !== POR_CHAVE ? ponta : { valor: ponta.valor, nome: ponta.nome, mandar: false, aberta: ponta.aberta });
  return new Query(q.banco, q.caminho, new Filtro(indice, semNome(inicio), semNome(fim), limite, doFim, escreverJson), ordenada);
}

function ordenarPor(tipo: string, indice: string): QueryConstraint {
  return new QueryConstraint(tipo, (q) => {
    if (q.ordenada) throw invalido(`${tipo}: só um orderBy por consulta`);
    const { inicio, fim, limite, doFim } = q.filtro;
    return refazer(q, indice, inicio, fim, limite, doFim, true);
  });
}
export function orderByChild(path: string): QueryConstraint { return ordenarPor("orderByChild", conferirCaminho(path, "orderByChild").join("/")); }
export function orderByKey(): QueryConstraint { return ordenarPor("orderByKey", POR_CHAVE); }
export function orderByValue(): QueryConstraint { return ordenarPor("orderByValue", POR_VALOR); }

function limitar(tipo: string, quantos: number, doFim: boolean): QueryConstraint {
  if (!Number.isInteger(quantos) || quantos <= 0) throw invalido(`${tipo}: espera um inteiro maior que zero`);
  return new QueryConstraint(tipo, (q) => {
    if (q.filtro.limite > 0) throw invalido(`${tipo}: só um limite por consulta`);
    return refazer(q, q.filtro.indice, q.filtro.inicio, q.filtro.fim, quantos, doFim, q.ordenada);
  });
}
export function limitToFirst(limit: number): QueryConstraint { return limitar("limitToFirst", limit, false); }
export function limitToLast(limit: number): QueryConstraint { return limitar("limitToLast", limit, true); }

function ponta(tipo: string, doComeco: boolean, valor: Valor, chave: string | undefined, aberta: boolean): QueryConstraint {
  if (chave !== undefined && !serveDeNome(chave)) throw invalido(`${tipo}: "${chave}" não serve de nome`);
  // Sem nome, `startAfter` pula todos os de valor igual, e `startAt` leva todos
  const nome = chave ?? (doComeco === aberta ? ULTIMO_NOME : PRIMEIRO_NOME), nova: Ponta = { valor: conferir(valor, tipo), nome, mandar: chave !== undefined || aberta, aberta };
  return new QueryConstraint(tipo, (q) => {
    const { indice, inicio, fim, limite, doFim } = q.filtro;
    if ((doComeco ? inicio : fim) !== null) throw invalido(`${tipo}: a consulta já tem ${doComeco ? "começo" : "fim"}`);
    return refazer(q, indice, doComeco ? nova : inicio, doComeco ? fim : nova, limite, doFim, q.ordenada);
  });
}
export function startAt(value: Valor = null, key?: string): QueryConstraint { return ponta("startAt", true, value, key, false); }
export function startAfter(value: Valor, key?: string): QueryConstraint { return ponta("startAfter", true, value, key, true); }
export function endAt(value: Valor, key?: string): QueryConstraint { return ponta("endAt", false, value, key, false); }
export function endBefore(value: Valor, key?: string): QueryConstraint { return ponta("endBefore", false, value, key, true); }
export function equalTo(value: Valor, key?: string): QueryConstraint {
  const de = ponta("equalTo", true, value, key, false), ate = ponta("equalTo", false, value, key, false);
  return new QueryConstraint("equalTo", (q) => ate.aplicar(de.aplicar(q)));
}
