// Cliente do WebChannel (versão 8 do protocolo do Closure), o transporte de `Listen` e `Write` do Firestore sobre HTTP comum.
// Ida: um POST por vez, com uma ou mais mensagens numeradas por `ofs`. Volta: um GET longo com blocos `tamanho\n[[id,[mensagem]],...]`.
// Escrito a partir do comportamento de goog.labs.net.webChannel (Closure Library, Apache 2.0) e do tráfego observado no emulador.
import "native:string";
import type { Cancelar, Par, Plataforma } from "../plataforma.ts";

export interface FalhaDeCanal {
  readonly status: number | null;
  readonly motivo: string;
}

/** `V` é o valor JSON de quem lê: `unknown` com o `JSON` da linguagem, `Json` com o leitor próprio. */
export interface OpcoesDeCanal<V> {
  /** Endereço do canal, sem parâmetros. */
  readonly url: string;
  /** Parâmetros repetidos em todo pedido (`database`, que o servidor usa para rotear). */
  readonly parametros: readonly Par[];
  /** Vão dentro do corpo do primeiro POST, para o navegador não fazer o pedido prévio de CORS. */
  readonly cabecalhosIniciais: readonly Par[];
  ler(json: string): V;
  /** Os itens de uma lista, um a cada chamada, lidos só quando pedidos; `undefined` depois do último. */
  umPorVez(json: string): () => V | undefined;
  /** Os itens, se o valor é uma lista. */
  itens(valor: V | undefined): readonly V[] | null;
  aberto(): void;
  /** Objeto JSON como veio do servidor; quem usa o canal confere a forma. */
  mensagem(mensagem: V): void;
  /** Uma vez só. `null` quando o servidor encerrou por vontade própria. Não é chamada depois de `fechar()`. */
  fechado(falha: FalhaDeCanal | null): void;
}

export interface Canal {
  /** O primeiro envio abre o canal e vai junto na abertura. */
  enviar(json: string): void;
  fechar(): void;
}

const MAXIMO_POR_POST = 1000;
const TENTATIVAS = 2;
const ESPERA_ENTRE_TENTATIVAS_MS = 500;
const VIDA_PADRAO_MS = 30_000;
// Largo como no SDK oficial: um lote grande em rede lenta demora, e um prazo curto o repetiria sem fim.
const PRAZO_DO_POST_MS = 600_000;
const VOLTA_PERDIDA_MS = 3_000;
/** Quanto se lê sem devolver a vez: a primeira resposta de uma escuta traz milhares de documentos, e a tela divide a linha com eles. */
const FATIA_MS = 6, ENTRE_FATIAS_MS = 1;

/** No ts-native de hoje o texto é contado em bytes UTF-8. A conta se ajusta sozinha quando ele passar a UTF-16. */
const TEXTO_EM_BYTES = "é".length === 2;

/** Onde termina o trecho de `unidades` UTF-16 que começa em `inicio`; além do fim do texto quando ele ainda não chegou inteiro. */
export function fimDoTrecho(texto: string, inicio: number, unidades: number, emBytes: boolean): number {
  if (!emBytes) return inicio + unidades;
  let i = inicio;
  for (let faltam = unidades; faltam > 0;) {
    if (i >= texto.length) return texto.length + 1;
    const byte = texto.charCodeAt(i);
    // Fora do plano básico (4 bytes) são duas unidades; os outros caracteres, uma.
    i += byte < 0x80 ? 1 : byte < 0xe0 ? 2 : byte < 0xf0 ? 3 : 4;
    faltam -= byte < 0xf0 ? 1 : 2;
  }
  return i;
}

/** Junta pedaços e devolve os blocos completos. O tamanho conta unidades UTF-16. */
export function criarSeparador(): (pedaco: string) => string[] {
  // Um bloco de megabytes chega em centenas de pedaços: só se juntam quando dá para ele estar inteiro
  let partes: string[] = [], chegou = 0, precisa = 0;
  return (pedaco) => {
    partes.push(pedaco);
    chegou += pedaco.length;
    if (chegou < precisa) return [];
    const tudo = partes.join(""), blocos: string[] = [];
    // Anda por `tudo` sem recortá-lo a cada bloco: um pedaço pode trazer mil
    let inicio = 0;
    precisa = 0;
    for (;;) {
      const quebra = tudo.indexOf("\n", inicio);
      if (quebra < 0) break;
      const tamanho = Number(tudo.slice(inicio, quebra));
      if (!Number.isInteger(tamanho) || tamanho < 0) throw new Error("bloco do WebChannel sem tamanho");
      const fim = fimDoTrecho(tudo, quebra + 1, tamanho, TEXTO_EM_BYTES);
      if (tudo.length < fim) {
        // Em bytes pode faltar mais do que isto, nunca menos
        precisa = quebra + 1 + tamanho - inicio;
        break;
      }
      blocos.push(tudo.slice(quebra + 1, fim));
      inicio = fim;
    }
    partes = [tudo.slice(inicio)];
    chegou = tudo.length - inicio;
    return blocos;
  };
}

export function criarCanal<V>(ambiente: Plataforma, opcoes: OpcoesDeCanal<V>): Canal {
  let estado: "novo" | "abrindo" | "aberto" | "fechado" = "novo";
  let sid = "";
  let sessao: string | null = null;
  let vidaMs = VIDA_PADRAO_MS;
  let ultimoRecebido = 0;
  let enviados = 0;
  let rid = numeroAleatorio(100_000);
  let idaOcupada = false;
  let falhasDaVolta = 0;
  let voltaDesde = 0;
  let cancelarIda: Cancelar = nada;
  let cancelarPrazo: Cancelar = nada;
  let cancelarVolta: Cancelar = nada;
  let cancelarVigia: Cancelar = nada;
  let cancelarEspera: Cancelar = nada;
  const fila: string[] = [];
  /** Blocos da volta à espera de leitura, e o que fazer quando ela acabar de ser lida. */
  let chegados: string[] = [], lidos = 0, lendo = false;
  /** O que falta do bloco que está sendo lido. */
  let resto: (() => V | undefined) | null = null;
  let depois: (() => void) | null = null;
  let cancelarLeitura: Cancelar = nada;

  function numeroAleatorio(limite: number): number {
    return ambiente.aleatorio.bytes(4).reduce((soma, byte) => soma * 256 + byte, 0) % limite;
  }

  function endereco(proprios: readonly (readonly [string, string])[]): string {
    const partes: (readonly [string, string])[] = [["VER", "8"], ...opcoes.parametros, ...proprios];
    if (sessao !== null) partes.push(["gsessionid", sessao]);
    partes.push(["zx", numeroAleatorio(2 ** 31).toString(36)], ["t", "1"]);
    return opcoes.url + "?" + partes.map(([nome, valor]) => `${nome}=${encodeURIComponent(valor)}`).join("&");
  }

  function pararTudo(): void {
    estado = "fechado";
    cancelarIda();
    cancelarPrazo();
    cancelarVolta();
    cancelarVigia();
    cancelarEspera();
    cancelarLeitura();
    chegados = [];
    lidos = 0;
    resto = null;
    lendo = false;
    depois = null;
  }

  function terminar(falha: FalhaDeCanal | null): void {
    if (estado === "fechado") return;
    pararTudo();
    opcoes.fechado(falha);
  }

  function lista(bloco: string): readonly V[] {
    const lidos = opcoes.itens(opcoes.ler(bloco));
    if (lidos === null) throw new Error("bloco do WebChannel não é uma lista");
    return lidos;
  }

  /** Uma entrega, `[id,[dados]]`. Um bloco é uma lista delas. Repetidas (o servidor reenvia o que não foi confirmado) são puladas. */
  function receber(entrega: V): void {
    if (estado === "fechado") return;
    const partes = opcoes.itens(entrega) ?? [], id = partes[0], dados = opcoes.itens(partes[1]);
    if (typeof id !== "number" || dados === null) throw new Error("entrega do WebChannel sem número ou sem dados");
    if (id <= ultimoRecebido && !(id === 0 && estado === "abrindo")) return;
    ultimoRecebido = id;
    const primeiro = dados[0];
    if (primeiro !== undefined && primeiro !== null && typeof primeiro === "object") opcoes.mensagem(primeiro);
    else if (primeiro === "c") {
      const vida = dados[5];
      sid = String(dados[1]);
      if (typeof vida === "number" && vida > 0) vidaMs = vida;
    } else if (primeiro === "stop" || primeiro === "close") terminar(null);
  }

  function postar(tentativa: number, lote: readonly string[], primeiro: number, numero: number): void {
    const abrindo = estado === "abrindo";
    const separar = criarSeparador();
    let status = 0;
    let texto = "";
    const campos = [`count=${lote.length}`, `ofs=${primeiro}`, ...lote.map((json, i) => `req${i}___data__=${encodeURIComponent(json)}`)];
    if (abrindo) campos.unshift(`headers=${encodeURIComponent(opcoes.cabecalhosIniciais.map(([n, v]) => `${n}:${v}\r\n`).join(""))}`);
    const proprios: [string, string][] = [["RID", String(numero)]];
    if (abrindo) proprios.push(["CVER", "22"], ["X-HTTP-Session-Id", "gsessionid"]);
    else proprios.push(["SID", sid], ["AID", String(ultimoRecebido)]);
    idaOcupada = true;
    // No protocolo, o POST repetido leva o mesmo RID e `ofs` para o servidor descartar a cópia, e uma abertura sem dono expira sozinha.
    // A abertura também se repete: no Node e no Bun ela às vezes cai com ECONNRESET, ao que parece num socket reaproveitado que o servidor já fechou.
    const falhar = (motivo: string): void => {
      cancelarPrazo();
      if (tentativa >= TENTATIVAS) return terminar({ status: null, motivo });
      cancelarIda = ambiente.relogio.agendar(ESPERA_ENTRE_TENTATIVAS_MS * (tentativa - 1), () => postar(tentativa + 1, lote, primeiro, numero));
    };
    cancelarPrazo = ambiente.relogio.agendar(PRAZO_DO_POST_MS, () => {
      cancelarIda();
      falhar("sem resposta no prazo");
    });
    cancelarIda = ambiente.rede.abrir(
      { metodo: "POST", url: endereco(proprios), cabecalhos: [["Content-Type", "application/x-www-form-urlencoded"]], corpo: campos.join("&") },
      {
        inicio(codigo, cabecalho) {
          status = codigo;
          if (abrindo) sessao = cabecalho("X-HTTP-Session-Id");
        },
        texto(pedaco) { texto += pedaco; },
        fim() {
          cancelarPrazo();
          idaOcupada = false;
          if (status !== 200) return terminar({ status, motivo: texto });
          try {
            const blocos = separar(texto);
            if (abrindo) {
              for (const bloco of blocos) for (const entrega of lista(bloco)) receber(entrega);
              if (estado === "fechado") return;
              if (sid === "") return terminar({ status, motivo: "abertura sem SID" });
              estado = "aberto";
              opcoes.aberto();
              ouvirVolta();
            } else blocos.forEach(conferirVolta);
          } catch (motivo) {
            return terminar({ status, motivo: String(motivo) });
          }
          bombear();
        },
        erro: falhar,
      },
    );
  }

  /** Resposta de um POST: `[temVolta, últimoId, bytesPendentes]`. Sem volta no servidor, a nossa conexão morreu calada. */
  function conferirVolta(bloco: string): void {
    if (lista(bloco)[0] === 0 && voltaDesde > 0 && ambiente.relogio.agora() - voltaDesde > VOLTA_PERDIDA_MS) {
      cancelarVolta();
      ouvirVolta();
    }
  }

  function bombear(): void {
    if (idaOcupada || fila.length === 0 || estado === "fechado" || estado === "abrindo") return;
    if (estado === "novo") estado = "abrindo";
    const lote = fila.splice(0, MAXIMO_POR_POST);
    const primeiro = enviados;
    enviados += lote.length;
    postar(1, lote, primeiro, rid++);
  }

  function vigiar(): void {
    cancelarVigia();
    cancelarVigia = ambiente.relogio.agendar(vidaMs * 1.5, () => {
      cancelarVolta();
      reabrirVolta("servidor calado além do prazo");
    });
  }

  /** Lê os blocos na ordem, uma fatia de cada vez. Um bloco também se corta: a primeira resposta pode ser um só, de alguns megabytes. */
  function lerChegados(): void {
    const desde = ambiente.relogio.agora();
    lendo = true;
    while (resto !== null || lidos < chegados.length) {
      try {
        if (resto === null) resto = opcoes.umPorVez(chegados[lidos++]!);
        const entrega = resto();
        if (entrega === undefined) resto = null;
        else receber(entrega);
      } catch (motivo) {
        return terminar({ status: 200, motivo: String(motivo) });
      }
      if (estado === "fechado") return;
      if ((resto !== null || lidos < chegados.length) && ambiente.relogio.agora() - desde >= FATIA_MS) {
        cancelarLeitura = ambiente.relogio.agendar(ENTRE_FATIAS_MS, lerChegados);
        return;
      }
    }
    chegados = [];
    lidos = 0;
    lendo = false;
    const acabou = depois;
    depois = null;
    acabou?.();
  }

  /** A volta acabou: a próxima diz ao servidor até onde se leu, então espera a leitura. */
  function quandoLer(acabou: () => void): void {
    if (lendo) depois = acabou;
    else acabou();
  }

  function reabrirVolta(motivo: string): void {
    if (estado !== "aberto") return;
    cancelarVigia();
    falhasDaVolta++;
    if (falhasDaVolta > TENTATIVAS) return terminar({ status: null, motivo });
    cancelarEspera = ambiente.relogio.agendar(ESPERA_ENTRE_TENTATIVAS_MS * (falhasDaVolta - 1), ouvirVolta);
  }

  function ouvirVolta(): void {
    if (estado !== "aberto") return;
    const separar = criarSeparador();
    let status = 0;
    let recusa = "";
    voltaDesde = ambiente.relogio.agora();
    vigiar();
    const proprios: [string, string][] = [["RID", "rpc"], ["SID", sid], ["AID", String(ultimoRecebido)], ["CI", "0"], ["TYPE", "xmlhttp"]];
    cancelarVolta = ambiente.rede.abrir(
      { metodo: "GET", url: endereco(proprios), cabecalhos: [], corpo: null },
      {
        inicio(codigo) { status = codigo; },
        texto(pedaco) {
          if (status !== 200) return void (recusa += pedaco);
          falhasDaVolta = 0;
          vigiar();
          try {
            for (const bloco of separar(pedaco)) chegados.push(bloco);
            if (!lendo) lerChegados();
          } catch (motivo) {
            terminar({ status, motivo: String(motivo) });
          }
        },
        fim() {
          if (status !== 200) return terminar({ status, motivo: recusa });
          quandoLer(() => reabrirVolta("servidor encerrou a volta sem dados"));
        },
        erro: (motivo) => quandoLer(() => reabrirVolta(motivo)),
      },
    );
  }

  return {
    enviar(json) {
      if (estado === "fechado") return;
      fila.push(json);
      bombear();
    },
    fechar() {
      if (estado === "fechado") return;
      const avisar = sid !== "";
      const url = endereco([["RID", String(rid++)], ["SID", sid], ["TYPE", "terminate"]]);
      pararTudo();
      if (avisar) ambiente.rede.abrir({ metodo: "POST", url, cabecalhos: [], corpo: "" }, { inicio: nada, texto: nada, fim: nada, erro: nada });
    },
  };
}

function nada(): void {}
