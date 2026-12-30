// Um pedido HTTP com corpo e resposta em JSON, e a leitura de `Json` que o login e o Firestore dividem.
import { Map } from "native:map";
import { campo, lerJson, type Json } from "../nucleo/json.ts";
import type { Par } from "../plataforma.ts";
import { nativo } from "../plataformas/nativo.ts";

export interface Resposta {
  readonly status: number;
  readonly corpo: Json;
}

const PRAZO_MS = 30_000;

/** O servidor fecha uma conexão parada no instante em que a reaproveitamos, e o sistema só repete sozinho o que é leitura. */
const REPETIR_EM_MS = [50, 400];

/**
 * Rejeita só quando não houve resposta. Conexão perdida se repete, como o Firestore oficial faz com gravações (o login oficial não repete): tudo que passa por aqui pode chegar duas vezes ao servidor.
 * O que não pode vai por `pedirUmaVez`. `cru`: o de `lerJson`.
 */
export async function pedir(metodo: "GET" | "POST", url: string, cabecalhos: readonly Par[], corpo: string | null, cru = ""): Promise<Resposta> {
  for (const espera of REPETIR_EM_MS) {
    try {
      return await pedirUmaVez(metodo, url, cabecalhos, corpo, cru);
    } catch (motivo) {
      if (motivo instanceof RespostaInutil) throw motivo;
    }
    await new Promise<void>((pronto) => { nativo.relogio.agendar(espera, () => pronto()); });
  }
  return pedirUmaVez(metodo, url, cabecalhos, corpo, cru);
}

/** O servidor recebeu o pedido, ou já esperamos demais: repetir não ajuda. */
class RespostaInutil extends Error {}

export function pedirUmaVez(metodo: "GET" | "POST", url: string, cabecalhos: readonly Par[], corpo: string | null, cru = ""): Promise<Resposta> {
  return new Promise<Resposta>((resolver, rejeitar) => {
    let status = 0, recebido = "";
    const cancelar = nativo.rede.abrir({ metodo, url, cabecalhos, corpo }, {
      inicio(codigo) { status = codigo; },
      texto(pedaco) { recebido += pedaco; },
      fim() {
        desarmar();
        try {
          resolver({ status, corpo: recebido === "" ? null : lerJson(recebido, cru) });
        } catch {
          rejeitar(new RespostaInutil(`resposta ${status} que não é JSON`));
        }
      },
      erro(motivo) {
        desarmar();
        rejeitar(new Error(motivo));
      },
    });
    const desarmar = nativo.relogio.agendar(PRAZO_MS, () => {
      cancelar();
      rejeitar(new RespostaInutil("sem resposta no prazo"));
    });
  });
}

export function objeto(campos: readonly (readonly [string, Json])[]): Json {
  const o = new Map<string, Json>();
  for (const [nome, valor] of campos) o.set(nome, valor);
  return o;
}

export function texto(valor: Json | undefined): string {
  return typeof valor === "string" ? valor : "";
}

export function itens(valor: Json | undefined): Json[] {
  return Array.isArray(valor) ? valor : [];
}

/** `campo` de `campo`. */
export function dentro(valor: Json | undefined, ...nomes: string[]): Json | undefined {
  let atual = valor;
  for (const nome of nomes) atual = campo(atual, nome);
  return atual;
}

/** O valor em objetos comuns, para o app. */
export function montar(valor: Json): unknown {
  if (valor === null || typeof valor === "string" || typeof valor === "number" || typeof valor === "boolean") return valor;
  if (Array.isArray(valor)) return valor.map((item) => montar(item));
  const pares: [string, unknown][] = [];
  valor.forEach((item, nome) => { pares.push([nome, montar(item)]); });
  return Object.fromEntries(pares);
}
