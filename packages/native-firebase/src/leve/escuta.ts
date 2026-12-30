// As escutas de um banco: um canal só, com um alvo por `onSnapshot`. Guarda o que o servidor mandou e entrega só nos instantes consistentes.
import { Map } from "native:map";
import { campo, escreverJson, lerJson, lerUmPorVez, type Json } from "../nucleo/json.ts";
import { criarCanal, type Canal } from "../nucleo/webchannel.ts";
import type { Cancelar, Par } from "../plataforma.ts";
import { nativo } from "../plataformas/nativo.ts";
import { FirebaseError, type FirebaseApp } from "./app.ts";
import { itens, objeto, texto } from "./pedir.ts";

/** Um documento que o servidor mandou, com os campos no texto do protocolo: quem precisa deles os lê dali (`decodificarCampos`). */
export class Documento {
  constructor(readonly nome: string, /** `updateTime` */ readonly instante: string, readonly campos: string) {}
}
/** O nome do campo que `lerJson` deixa como texto. */
export const CAMPOS = "fields";
export function abrirDocumento(veio: Json | undefined): Documento {
  return new Documento(texto(campo(veio, "name")), texto(campo(veio, "updateTime")), texto(campo(veio, CAMPOS)));
}
export interface Mudanca {
  readonly tipo: "added" | "modified" | "removed";
  readonly documento: Documento;
}
/** Todos os documentos do alvo, por endereço, e o que mudou desde a entrega anterior. */
export type Entrega = (documentos: Map<string, Documento>, mudancas: readonly Mudanca[]) => void;

/** Um `onSnapshot`. */
interface Ouvinte {
  readonly entregar: Entrega;
  readonly falhar: (erro: FirebaseError) => void;
  /** Já recebeu a primeira foto. */
  entregue: boolean;
}

/** Uma consulta no servidor. As iguais dividem o mesmo alvo, como no SDK oficial: um download e uma cópia para todas. */
interface Alvo {
  id: number;
  /** `query` ou `documents`, no formato do protocolo. */
  readonly pedido: readonly [string, Json];
  /** O pedido em texto: o que torna duas consultas iguais. */
  readonly chave: string;
  ouvintes: Ouvinte[];
  readonly documentos: Map<string, Documento>;
  /** O que foi entregue antes, só dos documentos tocados desde então. `null`: não estava lá. */
  readonly antes: Map<string, Documento | null>;
  /** De onde continuar depois de uma queda, para o servidor mandar só a diferença. */
  retomada: string;
  atual: boolean;
}

/** Como no SDK oficial: 1 s, 1,5 vez mais a cada falha, até 1 minuto. */
const ENTRE_ENTREGAS_MS = 1, PRIMEIRA_ESPERA_MS = 1000, MAIOR_ESPERA_MS = 60_000, AUMENTO = 1.5;

export function erroDoServidor(erro: Json | undefined, padrao: string): FirebaseError {
  const status = texto(campo(erro, "status")), numero = campo(erro, "code"), mensagem = texto(campo(erro, "message"));
  const codigo = status !== "" ? status.toLowerCase().replaceAll("_", "-") : typeof numero === "number" ? CODIGOS[numero] ?? padrao : padrao;
  return new FirebaseError(codigo, mensagem === "" ? codigo : mensagem);
}
/** `cause` de um alvo vem com o número do gRPC, na ordem de google.rpc.Code. */
const CODIGOS = ["ok", "cancelled", "unknown", "invalid-argument", "deadline-exceeded", "not-found", "already-exists", "permission-denied", "resource-exhausted", "failed-precondition", "aborted", "out-of-range", "unimplemented", "internal", "unavailable", "data-loss", "unauthenticated"];

export class Escutas {
  private readonly alvos = new Map<number, Alvo>();
  private canal: Canal | null = null;
  /** Cada abertura tem um número: o que chega de uma anterior é ignorado. */
  private abertura = 0;
  private abrindo = false;
  private proximo = 2;
  private espera = 0;
  private esperando = false;
  private renovar = false;
  private cancelarEspera: Cancelar = () => {};
  /** Alvos com foto pronta. Uma por vez, para a tela andar entre elas. */
  private prontos: Alvo[] = [];
  /** O que chegou antes de a última foto sair: já é de outro instante. */
  private guardadas: Json[] = [];
  private entregando = false;

  constructor(private readonly app: FirebaseApp, private readonly banco: string, private readonly endereco: () => string) {
    app.aoTrocarToken.add(() => { if (this.alvos.size > 0) this.reabrir(); });
  }

  ouvir(pedido: readonly [string, Json], entregar: Entrega, falhar: (erro: FirebaseError) => void): () => void {
    const ouvinte: Ouvinte = { entregar, falhar, entregue: false }, chave = pedido[0] + escreverJson(pedido[1]);
    let alvo = [...this.alvos.values()].find((a) => a.chave === chave);
    if (alvo !== undefined) {
      alvo.ouvintes.push(ouvinte);
      // Sem nada pendente do servidor, o que já está aqui é a primeira foto
      if (alvo.atual && alvo.antes.size === 0) this.aprontar(alvo);
    } else {
      alvo = { id: this.numero(), pedido, chave, ouvintes: [ouvinte], documentos: new Map<string, Documento>(), antes: new Map<string, Documento | null>(), retomada: "", atual: false };
      this.alvos.set(alvo.id, alvo);
      if (this.canal !== null) this.pedirAlvo(alvo);
      else if (!this.abrindo && !this.esperando) this.abrir();
    }
    const dele = alvo;
    return () => {
      dele.ouvintes = dele.ouvintes.filter((o) => o !== ouvinte);
      if (dele.ouvintes.length > 0 || this.alvos.get(dele.id) !== dele) return;
      this.alvos.delete(dele.id);
      if (this.alvos.size === 0) this.fechar();
      else this.largar(dele.id);
    };
  }

  private numero(): number {
    const id = this.proximo;
    this.proximo += 2;
    return id;
  }

  private fechar(): void {
    this.abertura++;
    this.abrindo = false;
    this.esperando = false;
    this.cancelarEspera();
    // A próxima conexão continua do último `resumeToken`, e o servidor manda estas de novo
    this.guardadas = [];
    this.canal?.fechar();
    this.canal = null;
  }

  /** Refaz a conexão já, com o token de agora. */
  private reabrir(): void {
    this.fechar();
    this.abrir();
  }

  private abrir(): void {
    const vez = ++this.abertura, credencial = this.app.credencial, renovar = this.renovar;
    this.abrindo = true;
    this.renovar = false;
    (credencial === null ? Promise.resolve(null) : credencial.token(renovar)).then(
      (token) => { if (vez === this.abertura) this.conectar(vez, token); },
      () => { if (vez === this.abertura) this.caiu(); },
    );
  }

  private conectar(vez: number, token: string | null): void {
    const cabecalhos: Par[] = [["Content-Type", "text/plain"]], chave = this.app.options.apiKey;
    if (token !== null) cabecalhos.push(["Authorization", `Bearer ${token}`]);
    if (chave !== undefined && chave !== "") cabecalhos.push(["x-goog-api-key", chave]);
    this.abrindo = false;
    this.canal = criarCanal<Json>(nativo, {
      url: `${this.endereco()}/google.firestore.v1.Firestore/Listen/channel`,
      parametros: [["database", this.banco]],
      cabecalhosIniciais: cabecalhos,
      ler: (bloco) => lerJson(bloco, CAMPOS),
      umPorVez: (bloco) => lerUmPorVez(bloco, CAMPOS),
      itens: (valor) => (Array.isArray(valor) ? valor : null),
      aberto() {},
      mensagem: (m) => {
        if (vez !== this.abertura) return;
        if (this.entregando) this.guardadas.push(m);
        else this.receber(m);
      },
      fechado: () => { if (vez === this.abertura) this.caiu(); },
    });
    for (const alvo of this.alvos.values()) this.pedirAlvo(alvo);
  }

  /** A conexão acabou sem ninguém pedir. O que já chegou fica, e a próxima continua dali. */
  private caiu(): void {
    this.fechar();
    if (this.alvos.size === 0) return;
    this.espera = this.espera === 0 ? PRIMEIRA_ESPERA_MS : Math.min(this.espera * AUMENTO, MAIOR_ESPERA_MS);
    this.esperando = true;
    this.cancelarEspera = nativo.relogio.agendar(this.espera, () => {
      this.esperando = false;
      this.abrir();
    });
  }

  private pedirAlvo(alvo: Alvo): void {
    alvo.atual = false;
    const campos: [string, Json][] = [["targetId", alvo.id], alvo.pedido[0] === "query" ? ["query", alvo.pedido[1]] : ["documents", alvo.pedido[1]]];
    if (alvo.retomada !== "") campos.push(["resumeToken", alvo.retomada]);
    this.canal?.enviar(escreverJson(objeto([["database", this.banco], ["addTarget", objeto(campos)]])));
  }

  private largar(id: number): void {
    this.canal?.enviar(escreverJson(objeto([["database", this.banco], ["removeTarget", id]])));
  }

  /** Esquece o que veio do servidor, mas não o que a tela já tem: a próxima entrega é a diferença entre os dois. */
  private zerar(alvo: Alvo): void {
    for (const nome of [...alvo.documentos.keys()]) this.guardar(alvo, nome, null);
    alvo.retomada = "";
    alvo.atual = false;
  }

  private recomecar(alvo: Alvo): void {
    this.zerar(alvo);
    this.alvos.delete(alvo.id);
    this.largar(alvo.id);
    alvo.id = this.numero();
    this.alvos.set(alvo.id, alvo);
    this.pedirAlvo(alvo);
  }

  private guardar(alvo: Alvo, nome: string, documento: Documento | null): void {
    const agora = alvo.documentos.get(nome);
    if (agora === undefined && documento === null) return;
    if (!alvo.antes.has(nome)) alvo.antes.set(nome, agora ?? null);
    if (documento === null) alvo.documentos.delete(nome);
    else alvo.documentos.set(nome, documento);
  }

  private dosNumeros(numeros: Json | undefined): Alvo[] {
    const achados: Alvo[] = [];
    for (const n of itens(numeros)) {
      const alvo = typeof n === "number" ? this.alvos.get(n) : undefined;
      if (alvo !== undefined) achados.push(alvo);
    }
    return achados;
  }

  private receber(mensagem: Json): void {
    const erro = campo(mensagem, "error") ?? campo(itens(mensagem)[0], "error");
    if (erro !== undefined) {
      this.renovar = erroDoServidor(erro, "unknown").code === "unauthenticated";
      return this.caiu();
    }
    this.espera = 0;
    const mudou = campo(mensagem, "documentChange"), apagado = campo(mensagem, "documentDelete") ?? campo(mensagem, "documentRemove");
    const alvo = campo(mensagem, "targetChange"), filtro = campo(mensagem, "filter");
    if (mudou !== undefined) {
      const documento = abrirDocumento(campo(mudou, "document")), { nome } = documento;
      for (const a of this.dosNumeros(campo(mudou, "targetIds"))) this.guardar(a, nome, documento);
      for (const a of this.dosNumeros(campo(mudou, "removedTargetIds"))) this.guardar(a, nome, null);
    } else if (apagado !== undefined) {
      for (const a of this.dosNumeros(campo(apagado, "removedTargetIds"))) this.guardar(a, texto(campo(apagado, "document")), null);
    } else if (filtro !== undefined) {
      const numero = campo(filtro, "targetId"), a = typeof numero === "number" ? this.alvos.get(numero) : undefined, total = campo(filtro, "count");
      // O servidor contou outra quantidade: algo saiu enquanto a conexão estava fora, e ele não diz o quê
      if (a !== undefined && a.documentos.size !== (typeof total === "number" ? total : 0)) this.recomecar(a);
    } else if (alvo !== undefined) this.mudarAlvos(alvo);
  }

  private mudarAlvos(mudanca: Json): void {
    const tipo = texto(campo(mudanca, "targetChangeType")), numeros = itens(campo(mudanca, "targetIds")), retomada = texto(campo(mudanca, "resumeToken"));
    const alvos = numeros.length === 0 ? [...this.alvos.values()] : this.dosNumeros(numeros);
    if (tipo === "REMOVE") {
      const causa = campo(mudanca, "cause");
      for (const a of alvos) {
        this.alvos.delete(a.id);
        for (const o of a.ouvintes) o.falhar(erroDoServidor(causa, "unknown"));
      }
      if (this.alvos.size === 0) this.fechar();
      return;
    }
    for (const a of alvos) {
      if (tipo === "RESET") this.zerar(a);
      if (tipo === "CURRENT") a.atual = true;
      if (retomada !== "" && a.atual) a.retomada = retomada;
    }
    // Instante consistente: sem alvo nomeado e com hora de leitura
    if ((tipo === "" || tipo === "NO_CHANGE") && numeros.length === 0 && campo(mudanca, "readTime") !== undefined) for (const a of alvos) this.aprontar(a);
  }

  private aprontar(alvo: Alvo): void {
    if (!alvo.atual || (alvo.antes.size === 0 && alvo.ouvintes.every((o) => o.entregue)) || this.prontos.includes(alvo)) return;
    this.prontos.push(alvo);
    if (!this.entregando) this.agendarEntrega();
  }

  private agendarEntrega(): void {
    this.entregando = true;
    nativo.relogio.agendar(ENTRE_ENTREGAS_MS, () => {
      const alvo = this.prontos.shift();
      try {
        if (alvo !== undefined) this.entregar(alvo);
      } finally {
        this.seguir();
      }
    });
  }

  /** Depois de uma foto: a seguinte ou, se foi a última, o que o servidor disse enquanto isso. */
  private seguir(): void {
    while (this.prontos.length === 0) {
      const mensagem = this.guardadas.shift();
      if (mensagem === undefined) {
        this.entregando = false;
        return;
      }
      this.receber(mensagem);
    }
    this.agendarEntrega();
  }

  private entregar(alvo: Alvo): void {
    if (this.alvos.get(alvo.id) !== alvo) return;
    const mudancas: Mudanca[] = [];
    for (const [nome, antes] of alvo.antes) {
      const agora = alvo.documentos.get(nome);
      if (agora === undefined) {
        if (antes !== null) mudancas.push({ tipo: "removed", documento: antes });
      } else if (antes === null) mudancas.push({ tipo: "added", documento: agora });
      else if (antes.instante !== agora.instante) mudancas.push({ tipo: "modified", documento: agora });
    }
    alvo.antes.clear();
    for (const ouvinte of [...alvo.ouvintes]) {
      // Um ouvinte pode soltar outro ao receber a foto dele
      if (!alvo.ouvintes.includes(ouvinte) || (ouvinte.entregue && mudancas.length === 0)) continue;
      const todos: Mudanca[] = [];
      if (!ouvinte.entregue) for (const documento of alvo.documentos.values()) todos.push({ tipo: "added", documento });
      const dele = ouvinte.entregue ? mudancas : todos;
      ouvinte.entregue = true;
      ouvinte.entregar(alvo.documentos, dele);
    }
  }
}
