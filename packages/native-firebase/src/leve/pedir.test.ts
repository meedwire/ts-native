import "../testing/native-modules.ts";
import { afterEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:net";
const { dentro, montar, pedir, pedirUmaVez } = await import("./pedir.ts");
const { escreverJson, lerJson } = await import("../nucleo/json.ts");
const { hurry } = await import("../testing/fast-clock.ts");

const abertos: Server[] = [];
afterEach(() => { for (const servidor of abertos.splice(0)) servidor.close(); });

/** Um servidor que dá a cada pedido a resposta seguinte da lista; `null` corta a conexão sem responder. */
async function servidor(...respostas: (string | null)[]): Promise<{ url: string; pedidos: string[] }> {
  const pedidos: string[] = [];
  const s = createServer((conexao) => {
    conexao.on("error", () => {});
    conexao.on("data", (dado) => {
      pedidos.push(String(dado));
      const resposta = respostas.shift();
      if (typeof resposta === "string") conexao.end(resposta);
      else if (resposta === null) conexao.destroy();
    });
  });
  abertos.push(s);
  await new Promise<void>((pronto) => { s.listen(0, "127.0.0.1", () => pronto()); });
  const onde = s.address();
  return { url: `http://127.0.0.1:${typeof onde === "object" && onde !== null ? onde.port : 0}/x`, pedidos };
}
const http = (status: string, corpo: string): string => `HTTP/1.1 ${status}\r\nContent-Length: ${Buffer.byteLength(corpo)}\r\nConnection: close\r\n\r\n${corpo}`;

describe("um pedido", () => {
  test("leva o corpo e os cabeçalhos, e traz o status com o JSON", async () => {
    const { url, pedidos } = await servidor(http("400 Bad Request", '{"error":{"message":"não"}}'));
    const resposta = await pedir("POST", url, [["Content-Type", "application/json"], ["X-Um", "1"]], '{"a":1}');
    expect(resposta.status).toBe(400);
    expect(dentro(resposta.corpo, "error", "message")).toBe("não");
    expect(pedidos[0]).toMatch(/^POST \/x HTTP\/1\.1\r\n[^]*x-um: 1\r\n[^]*\r\n\r\n\{"a":1\}$/i);
  });
  test("conexão perdida se repete até duas vezes", async () => {
    const volta = await servidor(null, null, http("200 OK", "{}")), morto = await servidor(null, null, null, http("200 OK", "{}"));
    expect((await pedir("POST", volta.url, [], "{}")).status).toBe(200);
    expect(volta.pedidos.length).toBe(3);
    await expect(pedir("POST", morto.url, [], "{}")).rejects.toThrow();
    expect(morto.pedidos.length).toBe(3);
  });
  test("o que não pode chegar duas vezes não se repete, nem o que o servidor já respondeu", async () => {
    const criar = await servidor(null, http("200 OK", "{}")), estranho = await servidor(http("502 Bad Gateway", "<html>"), http("200 OK", "{}"));
    await expect(pedirUmaVez("POST", criar.url, [], "{}")).rejects.toThrow();
    expect(criar.pedidos.length).toBe(1);
    await expect(pedir("POST", estranho.url, [], "{}")).rejects.toThrow("resposta 502 que não é JSON");
    expect(estranho.pedidos.length).toBe(1);
  });
  test("servidor calado: desiste em 30 s", async () => {
    const { url, pedidos } = await servidor(), devagar = hurry(30);
    try {
      await expect(pedir("POST", url, [], "{}")).rejects.toThrow("sem resposta no prazo");
      expect(pedidos.length).toBe(1);
    } finally {
      devagar();
    }
  });
});

test("montar dá ao app objetos comuns", () => {
  const texto = '{"a":[1,{"b":null}],"c":true,"":"x"}';
  expect(montar(lerJson(texto))).toEqual(JSON.parse(texto));
  expect(escreverJson(lerJson(texto))).toBe(texto);
});
