import "../testing/native-modules.ts";
import { expect, test } from "bun:test";
import type { OuvinteDeResposta, Pedido, Plataforma } from "../plataforma.ts";
const { criarCanal, criarSeparador, fimDoTrecho } = await import("./webchannel.ts");
const { escreverJson, lerJson, lerUmPorVez } = await import("./json.ts");

const bloco = (entregas: unknown): string => { const t = JSON.stringify(entregas); return `${t.length}\n${t}`; };

test("blocos cortados em qualquer lugar saem inteiros e na ordem", () => {
  const blocos = ["é 😀 ".repeat(700), "", "b", "fim ção".repeat(90)], corrente = blocos.map((b) => `${b.length}\n${b}`).join("");
  for (const passo of [1, 2, 3, 7, 64, 1000, 5000]) {
    const separar = criarSeparador(), saiu: string[] = [];
    for (let i = 0; i < corrente.length; i += passo) saiu.push(...separar(corrente.slice(i, i + passo)));
    expect(saiu).toEqual(blocos);
  }
});

test("com o texto contado em bytes, o trecho para no mesmo caractere", () => {
  const texto = "a é — 😀 fim, ação 🍕", bytes = Buffer.from(texto).toString("latin1");
  for (let n = 0; n <= texto.length; n++) {
    if (/[\ud800-\udbff]/.test(texto.charAt(n - 1))) continue; // o meio de um par não é um corte possível
    expect(bytes.slice(0, fimDoTrecho(bytes, 0, n, true))).toBe(Buffer.from(texto.slice(0, n)).toString("latin1"));
  }
});

interface Aberto { readonly pedido: Pedido; readonly ouvinte: OuvinteDeResposta; cancelado: boolean }
/** O canal com relógio manual e respostas dadas à mão. */
function montar() {
  const pedidos: Aberto[] = [], agendados: { quando: number; acao: () => void }[] = [], visto: string[] = [];
  let agora = 0;
  const ambiente: Plataforma = {
    rede: { abrir(pedido, ouvinte) { const a: Aberto = { pedido, ouvinte, cancelado: false }; pedidos.push(a); return () => { a.cancelado = true; }; } },
    relogio: { agora: () => agora, agendar(ms, acao) { const x = { quando: agora + ms, acao }; agendados.push(x); return () => { const i = agendados.indexOf(x); if (i >= 0) agendados.splice(i, 1); }; } },
    aleatorio: { bytes: (n) => new Uint8Array(n) },
  };
  const canal = criarCanal(ambiente, {
    url: "http://x/canal", parametros: [["database", "d"]], cabecalhosIniciais: [["A", "b"]], ler: lerJson, umPorVez: lerUmPorVez, itens: (valor) => (Array.isArray(valor) ? valor : null),
    aberto: () => { visto.push("aberto"); },
    mensagem: (m) => { visto.push(escreverJson(m)); },
    fechado: (falha) => { visto.push(falha === null ? "fim" : `falha ${falha.status}`); },
  });
  const pedido = (i: number): Aberto => { const p = pedidos.at(i); if (p === undefined) throw new Error("pedido não feito"); return p; };
  const responder = (p: Aberto, status: number, texto: string): void => { p.ouvinte.inicio(status, () => null); p.ouvinte.texto(texto); p.ouvinte.fim(); };
  const passar = (ms: number): void => {
    const fim = agora + ms;
    for (;;) {
      const proximo = agendados.filter((x) => x.quando <= fim).sort((x, y) => x.quando - y.quando)[0];
      if (proximo === undefined) break;
      agendados.splice(agendados.indexOf(proximo), 1);
      agora = proximo.quando;
      proximo.acao();
    }
    agora = fim;
  };
  const parametro = (p: Aberto, nome: string): string | null => new URL(p.pedido.url).searchParams.get(nome);
  const abrir = (): Aberto => { canal.enviar("{}"); responder(pedido(0), 200, bloco([[0, ["c", "S1", "", 8, 12, 30000]]])); const volta = pedido(1); volta.ouvinte.inicio(200, () => null); return volta; };
  return { canal, visto, pedidos, pedido, responder, passar, parametro, abrir };
}

test("a volta que cai se reabre dizendo até onde leu, e o repetido é pulado", () => {
  const c = montar(), volta = c.abrir();
  volta.ouvinte.texto(bloco([[1, [{ m: 1 }]], [2, [{ m: 2 }]]]));
  volta.ouvinte.erro("caiu");
  c.passar(1);
  const outra = c.pedido(-1);
  expect(c.parametro(outra, "AID")).toBe("2");
  outra.ouvinte.inicio(200, () => null);
  outra.ouvinte.texto(bloco([[2, [{ m: 2 }]], [3, [{ m: 3 }]]]));
  expect(c.visto).toEqual(["aberto", '{"m":1}', '{"m":2}', '{"m":3}']);
});

test("um POST por vez, e o que falha é reenviado igual", () => {
  const c = montar();
  c.abrir();
  for (const n of [1, 2, 3]) c.canal.enviar(`{"n":${n}}`);
  expect(c.pedidos.length).toBe(3);
  const primeiro = c.pedido(2);
  primeiro.ouvinte.erro("caiu");
  c.passar(500);
  expect(c.pedido(3).pedido.corpo).toBe(primeiro.pedido.corpo);
  c.responder(c.pedido(3), 200, bloco([1, 0, 0]));
  expect(new URLSearchParams(c.pedido(4).pedido.corpo ?? "").get("count")).toBe("2");
});

test("sessão desconhecida e servidor calado encerram; fechar avisa o servidor", () => {
  const recusa = montar();
  recusa.abrir().ouvinte.erro("caiu");
  recusa.passar(1);
  recusa.responder(recusa.pedido(-1), 400, "Unknown SID");
  expect(recusa.visto).toEqual(["aberto", "falha 400"]);
  const calado = montar();
  calado.abrir();
  calado.passar(250_000);
  expect(calado.visto).toEqual(["aberto", "falha null"]);
  const fechado = montar(), aberta = fechado.abrir();
  fechado.canal.fechar();
  expect([aberta.cancelado, fechado.parametro(fechado.pedido(-1), "TYPE")]).toEqual([true, "terminate"]);
});
