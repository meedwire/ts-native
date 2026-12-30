// Adaptador do ts-native: `fetch` em fluxo (HTTP e TLS do sistema), WebSocket, timers e bytes aleatórios. Só este arquivo importa `native:*`.
import { randomBytes } from "native:crypto";
import { Date } from "native:date";
import { clearTimeout, setTimeout } from "native:timers";
import type { OuvinteDeResposta, Pedido, Plataforma } from "../plataforma.ts";

async function correr(pedido: Pedido, ouvinte: OuvinteDeResposta, sinal: AbortSignal): Promise<void> {
  try {
    const cabecalhos = new Headers();
    for (const [nome, valor] of pedido.cabecalhos) cabecalhos.set(nome, valor);
    const resposta = await fetch(pedido.url, { method: pedido.metodo, headers: cabecalhos, body: pedido.corpo, signal: sinal });
    if (sinal.aborted) return;
    ouvinte.inicio(resposta.status, (nome) => resposta.headers.get(nome));
    if (resposta.body !== null) {
      const leitor = resposta.body.getReader();
      const decodificador = new TextDecoder();
      for (;;) {
        const pedaco = await leitor.read();
        if (sinal.aborted) return;
        if (pedaco.done) break;
        ouvinte.texto(decodificador.decode(pedaco.value, { stream: true }));
        if (sinal.aborted) return;
      }
    }
  } catch (motivo) {
    if (!sinal.aborted) ouvinte.erro(motivo instanceof Error ? motivo.message : String(motivo));
    return;
  }
  ouvinte.fim();
}

export const nativo: Plataforma = {
  rede: {
    abrir(pedido, ouvinte) {
      const aborto = new AbortController();
      void correr(pedido, ouvinte, aborto.signal);
      return () => aborto.abort();
    },
  },
  relogio: {
    agora: () => Date.now(),
    agendar(ms, acao) {
      const id = setTimeout(() => acao(), ms);
      return () => clearTimeout(id);
    },
  },
  aleatorio: { bytes: (quantos) => randomBytes(quantos) },
};

export interface Soquete {
  enviar(texto: string): void;
  /** Depois disto não chega mais nada. */
  fechar(): void;
}

/** `fechou` vem uma vez só, também quando nem abriu. O que se envia antes de abrir se perde. */
export interface OuvinteDoSoquete {
  texto(quadro: string): void;
  fechou(): void;
}

export function abrirSoquete(url: string, ouvinte: OuvinteDoSoquete): Soquete {
  let vivo = true;
  const soquete = new WebSocket(url), acabar = (): void => {
    if (!vivo) return;
    vivo = false;
    ouvinte.fechou();
  };
  soquete.onmessage = (evento) => { if (vivo) ouvinte.texto(String(evento.data)); };
  soquete.onerror = acabar;
  soquete.onclose = acabar;
  return {
    enviar(texto) { if (vivo && soquete.readyState === 1) soquete.send(texto); },
    fechar() {
      if (!vivo) return;
      vivo = false;
      soquete.close();
    },
  };
}
