// O canal do Realtime Database: um WebSocket por banco, que se refaz sozinho. O protocolo é o do SDK oficial (packages/database/src/realtime e
// core/PersistentConnection.ts, Apache 2.0): quadros de até 16 KB, um número por pedido, e o que o servidor manda sem ninguém pedir.
import "native:string";
import { Map } from "native:map";
import { campo, escreverJson, lerJson, type Json } from "../nucleo/json.ts";
import type { Cancelar } from "../plataforma.ts";
import { abrirSoquete, nativo, type Soquete } from "../plataformas/nativo.ts";
import type { FirebaseApp } from "./app.ts";
import { objeto, texto } from "./pedir.ts";

/** Como no oficial, 1 s e a volta imediata depois de 30 s no ar; o teto é 1 minuto, porque aqui ninguém avisa que a rede voltou (lá, 5). */
const PRIMEIRA_ESPERA_MS = 1000, MAIOR_ESPERA_MS = 60_000, AUMENTO = 1.5, FIRME_MS = 30_000;
const PRAZO_DE_ABRIR_MS = 30_000, QUADRO = 16_384;
/** Sem nada chegando por 45 s, pergunta se o servidor está aí; sem resposta em 15 s, a conexão morreu calada. */
const SILENCIO_MS = 45_000, RESPOSTA_MS = 15_000;
const RECUSAS_ATE_ESPERAR = 3, ESPERA_DA_RECUSA_MS = 30_000;

/** `disconnect`: a conexão caiu depois do envio, e não se sabe se valeu. */
export type Responder = (estado: string, dado: Json) => void;

/**
 * O que fazer com um pedido quando a conexão cai. `repete`: vai de novo na volta. `umaVez`: o que já foi falha com `disconnect`, e o que não foi espera.
 * `escuta`: some, porque `ligou` refaz todas.
 */
export type NaQueda = "repete" | "umaVez" | "escuta";

interface Pedido {
  readonly acao: string;
  readonly corpo: Json;
  readonly naQueda: NaQueda;
  readonly responder: Responder;
  enviado: boolean;
}

export interface Servidor {
  readonly seguro: boolean;
  readonly host: string;
  readonly banco: string;
  /** O emulador diz um endereço que só vale na máquina dele. */
  readonly emulador: boolean;
}

export interface DonoDoCanal {
  /** Quem está dentro já foi dito ao servidor: hora de pedir as escutas, que vão na frente do resto. `diferenca`: do relógio dele para o daqui. */
  ligou(diferenca: number): void;
  caiu(): void;
  /** Dado que ninguém pediu agora: mudança numa escuta, ou escuta recusada. */
  chegou(acao: string, corpo: Json): void;
}

export class Canal {
  /** Entre `ligou` e `caiu`. */
  ligado = false;
  /** O que o app deu. */
  private publico: Servidor;
  /** Para onde se conecta: o servidor diz um endereço mais direto, que pode deixar de existir. */
  private servidor: Servidor;
  private soquete: Soquete | null = null;
  /** Muda a cada conexão: o que vem de uma antiga não conta. */
  private vez = 0;
  private vezDoToken = 0;
  private usado = false;
  private parado = false;
  /** O servidor já cumprimentou. */
  private aberto = false;
  /** O servidor já sabe quem está dentro. */
  private pronto = false;
  private diferenca = 0;
  private sessao = "";
  private partes: string[] = [];
  private faltam = 0;
  private proximo = 1;
  private readonly pedidos = new Map<number, Pedido>();
  private token: string | null = null;
  private renovar = false;
  private recusas = 0;
  private espera = PRIMEIRA_ESPERA_MS;
  private tentouEm = 0;
  private abriuEm = 0;
  private ouviuEm = 0;
  private cancelarEspera: Cancelar = () => {};
  private cancelarVigia: Cancelar = () => {};

  constructor(private readonly app: FirebaseApp, servidor: Servidor, private readonly dono: DonoDoCanal) {
    this.publico = this.servidor = servidor;
    app.aoTrocarToken.add(() => { if (this.aberto) this.identificar(); });
  }

  get foiUsado(): boolean { return this.usado; }
  mudarServidor(servidor: Servidor): void { this.publico = this.servidor = servidor; }

  /** A primeira vez que alguém precisa do servidor. */
  usar(): void {
    if (this.usado) return;
    this.usado = true;
    this.abrir();
  }

  parar(): void {
    this.parado = true;
    this.cancelarEspera();
    this.cair();
  }

  seguir(): void {
    if (!this.parado) return;
    this.parado = false;
    this.espera = PRIMEIRA_ESPERA_MS;
    if (this.usado) this.abrir();
  }

  pedir(acao: string, corpo: Json, naQueda: NaQueda, responder: Responder): void {
    this.usar();
    const numero = this.proximo++, pedido: Pedido = { acao, corpo, naQueda, responder, enviado: false };
    this.pedidos.set(numero, pedido);
    if (this.pronto) this.enviar(numero, pedido);
  }

  // --- A conexão ---

  private abrir(): void {
    this.cancelarEspera();
    if (this.parado || this.soquete !== null) return;
    const vez = ++this.vez, { seguro, host, banco } = this.servidor;
    this.tentouEm = nativo.relogio.agora();
    const sessao = this.sessao === "" ? "" : "&ls=" + encodeURIComponent(this.sessao);
    this.soquete = abrirSoquete(`${seguro ? "wss" : "ws"}://${host}/.ws?v=5${sessao}&ns=${encodeURIComponent(banco)}`, {
      texto: (quadro) => { if (vez === this.vez) this.receber(quadro); },
      fechou: () => { if (vez === this.vez) this.cair(); },
    });
    this.vigiar(PRAZO_DE_ABRIR_MS, () => this.cair());
  }

  private vigiar(ms: number, acao: () => void): void {
    this.cancelarVigia();
    this.cancelarVigia = nativo.relogio.agendar(ms, acao);
  }

  /** Fecha o que houver e, se ninguém mandou parar, marca a volta. */
  private cair(): void {
    const { soquete, aberto, ligado } = this, agora = nativo.relogio.agora();
    this.vez++;
    this.vezDoToken++;
    this.cancelarVigia();
    this.soquete = null;
    this.aberto = this.pronto = this.ligado = false;
    this.partes = [];
    this.faltam = 0;
    if (soquete !== null) soquete.fechar();
    if (soquete !== null && !aberto) this.servidor = this.publico;
    const perdidos: Pedido[] = [];
    for (const [numero, pedido] of [...this.pedidos]) {
      if (pedido.naQueda === "escuta" || (pedido.enviado && pedido.naQueda === "umaVez")) {
        this.pedidos.delete(numero);
        if (pedido.naQueda === "umaVez") perdidos.push(pedido);
      }
      pedido.enviado = false;
    }
    if (!this.parado && soquete !== null) {
      if (aberto && this.recusas === 0 && agora - this.abriuEm > FIRME_MS) this.espera = PRIMEIRA_ESPERA_MS;
      // Sorteada, para mil aparelhos não voltarem no mesmo instante
      const falta = Math.max(0, this.espera - (agora - this.tentouEm)), sorte = (nativo.aleatorio.bytes(1)[0] ?? 0) / 255;
      this.espera = Math.min(MAIOR_ESPERA_MS, this.espera * AUMENTO);
      this.cancelarEspera();
      this.cancelarEspera = nativo.relogio.agendar(Math.floor(falta * sorte), () => this.abrir());
    }
    if (ligado) this.dono.caiu();
    for (const pedido of perdidos) pedido.responder("disconnect", null);
  }

  // --- Quem está dentro ---

  /** Diz ao servidor quem está dentro. Até lá os pedidos novos esperam: iriam com a pessoa anterior. */
  private identificar(): void {
    const vez = ++this.vezDoToken, { credencial } = this.app, { renovar } = this;
    this.pronto = false;
    this.renovar = false;
    (credencial === null ? Promise.resolve(null) : credencial.token(renovar)).then((token) => {
      if (vez !== this.vezDoToken) return;
      if (token !== null && token !== this.token) this.mandar("auth", objeto([["cred", token]]), (estado) => this.conferir(token, estado));
      if (token === null && this.token !== null) this.mandar("unauth", objeto([]), () => {});
      this.token = token;
      this.pronto = true;
      if (!this.ligado) {
        this.ligado = true;
        this.dono.ligou(this.diferenca);
      }
      for (const [numero, pedido] of [...this.pedidos]) if (this.pronto && !pedido.enviado) this.enviar(numero, pedido);
    }, () => {
      if (vez !== this.vezDoToken) return;
      this.renovar = renovar;
      this.cair();
    });
  }

  private conferir(token: string, estado: string): void {
    if (estado === "ok") this.recusas = 0;
    else if (estado !== "disconnect" && token === this.token) this.recusado();
  }

  /** O token venceu ou não vale: renova e volta. */
  private recusado(): void {
    this.renovar = true;
    if (++this.recusas >= RECUSAS_ATE_ESPERAR) this.espera = ESPERA_DA_RECUSA_MS;
    this.cair();
  }

  // --- O fio ---

  /** Fora da fila, na frente de todos. */
  private mandar(acao: string, corpo: Json, responder: Responder): void {
    const numero = this.proximo++, pedido: Pedido = { acao, corpo, naQueda: "umaVez", responder, enviado: false };
    this.pedidos.set(numero, pedido);
    this.enviar(numero, pedido);
  }

  private enviar(numero: number, pedido: Pedido): void {
    pedido.enviado = true;
    this.escrever(objeto([["t", "d"], ["d", objeto([["r", numero], ["a", pedido.acao], ["b", pedido.corpo]])]]));
  }

  private controlar(tipo: string): void {
    this.escrever(objeto([["t", "c"], ["d", objeto([["t", tipo], ["d", objeto([])]])]]));
  }

  private escrever(mensagem: Json): void {
    const { soquete } = this, inteira = escreverJson(mensagem);
    if (soquete === null) return;
    if (inteira.length <= QUADRO) { soquete.enviar(inteira); return; }
    const quadros: string[] = [];
    for (let i = 0; i < inteira.length;) {
      let fim = Math.min(inteira.length, i + QUADRO);
      const ultima = inteira.charCodeAt(fim - 1);
      if (fim < inteira.length && ultima >= 0xd800 && ultima <= 0xdbff) fim--; // não parte um emoji em dois quadros
      quadros.push(inteira.slice(i, fim));
      i = fim;
    }
    soquete.enviar(String(quadros.length));
    for (const quadro of quadros) soquete.enviar(quadro);
  }

  private receber(quadro: string): void {
    this.ouviuEm = nativo.relogio.agora();
    if (this.faltam === 0 && quadro.length <= 6 && /^\d+$/.test(quadro)) { this.faltam = Number(quadro); return; }
    if (this.faltam > 0) {
      this.partes.push(quadro);
      if (--this.faltam > 0) return;
    }
    const inteira = this.partes.length === 0 ? quadro : this.partes.join("");
    this.partes = [];
    let lida: Json;
    try {
      lida = lerJson(inteira);
    } catch {
      this.cair();
      return;
    }
    const conteudo = campo(lida, "d") ?? null;
    if (campo(lida, "t") === "c") this.controle(texto(campo(conteudo, "t")), campo(conteudo, "d") ?? null);
    else this.dado(conteudo);
  }

  private controle(tipo: string, conteudo: Json): void {
    if (tipo === "h") {
      const agora = nativo.relogio.agora(), instante = campo(conteudo, "ts"), host = texto(campo(conteudo, "h"));
      this.aberto = true;
      this.abriuEm = agora;
      this.token = null;
      this.sessao = texto(campo(conteudo, "s"));
      this.diferenca = typeof instante === "number" ? instante - agora : 0;
      if (host !== "") this.irPara(host);
      this.vigiarSilencio();
      this.identificar();
    } else if (tipo === "r") { // o banco mora noutro servidor
      if (typeof conteudo === "string") this.irPara(conteudo);
      this.tentouEm = 0;
      this.cair();
    } else if (tipo === "s") { // o servidor manda não voltar
      this.parar();
    } else if (tipo === "p") this.controlar("o");
  }

  private irPara(host: string): void {
    const { servidor } = this;
    if (!servidor.emulador) this.servidor = { seguro: servidor.seguro, host, banco: servidor.banco, emulador: false };
  }

  private vigiarSilencio(): void {
    this.vigiar(Math.max(0, this.ouviuEm + SILENCIO_MS - nativo.relogio.agora()), () => {
      const ultima = this.ouviuEm;
      if (nativo.relogio.agora() - ultima < SILENCIO_MS) { this.vigiarSilencio(); return; }
      this.controlar("p");
      this.vigiar(RESPOSTA_MS, () => { if (this.ouviuEm > ultima) this.vigiarSilencio(); else this.cair(); });
    });
  }

  private dado(conteudo: Json): void {
    const numero = campo(conteudo, "r"), corpo = campo(conteudo, "b") ?? null, acao = texto(campo(conteudo, "a"));
    if (typeof numero === "number") {
      const pedido = this.pedidos.get(numero);
      if (pedido === undefined) return;
      this.pedidos.delete(numero);
      pedido.responder(texto(campo(corpo, "s")), campo(corpo, "d") ?? null);
    } else if (acao === "ac") this.recusado();
    else this.dono.chegou(acao, corpo);
  }
}
