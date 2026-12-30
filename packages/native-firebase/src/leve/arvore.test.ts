import "../testing/native-modules.ts";
import { describe, expect, test } from "bun:test";
const { compararNomes, Filtro, iguais, plantar, partir, POR_CHAVE, POR_PRIORIDADE, POR_VALOR, PRIMEIRO_NOME, ULTIMO_NOME, VAZIO } = await import("./arvore.ts");
const { escreverJson, lerJson } = await import("../nucleo/json.ts");

const planta = (valor: unknown) => plantar(lerJson(JSON.stringify(valor)));
const nomes = (no: ReturnType<typeof planta>, indice: string): string[] => no.ordenados(indice).map(([nome]) => nome);

describe("a ordem", () => {
  test("nomes: inteiros de 32 bits primeiro, em ordem de número; depois texto", () => {
    expect(["b", "10", "a", "2", "-1", "02", "2147483648", ULTIMO_NOME, PRIMEIRO_NOME].sort(compararNomes)).toEqual([PRIMEIRO_NOME, "-1", "2", "02", "10", "2147483648", "a", "b", ULTIMO_NOME]);
  });
  test("valores: sem o campo, falso, verdadeiro, número, texto, pasta; o nome desempata", () => {
    const no = planta({ g: { v: { x: 1 } }, f: { v: "b" }, e: { v: "a" }, d: { v: 10 }, c: { v: 2 }, b: { v: true }, a: { v: false }, z: { w: 1 }, cc: { v: 2 } });
    expect(nomes(no, "v")).toEqual(["z", "a", "b", "c", "cc", "d", "e", "f", "g"]);
    expect(nomes(planta({ a: 3, b: 1, c: 2 }), POR_VALOR)).toEqual(["b", "c", "a"]);
    expect(nomes(planta({ a: { ".value": 1, ".priority": 2 }, b: { ".value": 1, ".priority": 1 }, c: 1 }), POR_PRIORIDADE)).toEqual(["c", "b", "a"]);
  });
});

describe("gravar num caminho", () => {
  const antes = planta({ a: { b: 1, c: 2 }, d: 3 });
  test("copia só o que está acima, e a árvore de antes não muda", () => {
    const depois = antes.com(["a", "b"], planta(9));
    expect(depois.val()).toEqual({ a: { b: 9, c: 2 }, d: 3 });
    expect(antes.val()).toEqual({ a: { b: 1, c: 2 }, d: 3 });
    expect(depois.em(["d"])).toBe(antes.em(["d"]));
  });
  test("apagar o último filho apaga a pasta; apagar o que não há devolve a mesma árvore", () => {
    expect(antes.com(["a", "b"], VAZIO).com(["a", "c"], VAZIO).val()).toEqual({ d: 3 });
    expect(antes.com(["x", "y"], VAZIO)).toBe(antes);
    expect(planta({ a: { b: null }, c: {}, d: [] }).existe).toBe(false);
  });
  test("iguais compara o conteúdo", () => {
    expect(iguais(antes, planta({ d: 3, a: { c: 2, b: 1 } }))).toBe(true);
    expect(iguais(antes, planta({ d: 3, a: { c: 2, b: "1" } }))).toBe(false);
  });
});

test("nomes 0, 1, 2… viram lista quando mais da metade está preenchida", () => {
  expect(planta(["a", "b"]).val()).toEqual(["a", "b"]);
  expect(planta({ 0: "a", 2: "c" }).val()).toEqual(["a", undefined, "c"]);
  expect(planta({ 0: "a", 9: "c" }).val()).toEqual({ 0: "a", 9: "c" });
  expect(planta({ 1: "a", x: "c" }).val()).toEqual({ 1: "a", x: "c" });
});

// Calculados fora daqui, com `openssl dgst -sha1 -binary | base64` sobre o texto que o protocolo manda
test("o resumo é o que o servidor calcula", () => {
  expect(VAZIO.resumo()).toBe("");
  expect(planta("a").resumo()).toBe("eMfSk0nU+CieTkCbO5r7cKNp7qU=");
  expect(planta(true).resumo()).toBe("E5z61QM0lN/U2WsOnusszCTkR8M=");
  expect(planta(1).resumo()).toBe("YPVfR2bXt/lcDjiQZ8pOkAd3qkQ=");
  expect(planta(2.5).resumo()).toBe("JcwhpD1KDfTGMpnrtjJLqxGpQ2c=");
  expect(planta({ a: 1 }).resumo()).toBe("gIphxiFGusLh2VwSNVKSvNu90m4=");
  expect(planta({ a: 1, 10: 1, 2: 1 }).resumo()).toBe("3Cw5i6/5RxJXNXczNNSVapD1KU4=");
  expect(planta({ ".value": "a", ".priority": 1 }).resumo()).toBe("Mh5R9Rxk6SEP+0a5KglrpE+fD44=");
});

describe("consultas", () => {
  const no = planta({ a: { n: 1 }, b: { n: 2 }, c: { n: 2 }, d: { n: 3 }, e: { n: 4 } });
  const ponta = (valor: number | string, nome: string, aberta = false) => ({ valor, nome, mandar: false, aberta });
  const janela = (...args: [string, ReturnType<typeof ponta> | null, ReturnType<typeof ponta> | null, number, boolean]): string => nomes(new Filtro(...args, escreverJson).janela(no), POR_CHAVE).join("");
  test("pontas fechadas e abertas", () => {
    expect(janela("n", ponta(2, PRIMEIRO_NOME), null, 0, false)).toBe("bcde");
    expect(janela("n", ponta(2, ULTIMO_NOME, true), null, 0, false)).toBe("de");
    expect(janela("n", ponta(2, "c"), ponta(3, ULTIMO_NOME), 0, false)).toBe("cd");
    expect(janela(POR_CHAVE, ponta("b", PRIMEIRO_NOME), ponta("d", ULTIMO_NOME, true), 0, false)).toBe("bc");
  });
  test("limites, do começo e do fim", () => {
    expect(janela("n", null, null, 2, false)).toBe("ab");
    expect(janela("n", null, null, 2, true)).toBe("de");
    expect(janela("n", null, ponta(3, ULTIMO_NOME), 2, true)).toBe("cd");
  });
  test("o que vai ao servidor", () => {
    expect(new Filtro("n", ponta(2, PRIMEIRO_NOME), null, 3, true, escreverJson).id).toBe('{"i":"n","l":3,"sin":true,"sp":2,"vf":"r"}');
    expect(new Filtro("n", null, null, 0, false, escreverJson).levaTudo).toBe(true);
  });
});

test("o caminho não tem barras sobrando", () => { expect(partir("//a/b//c/")).toEqual(["a", "b", "c"]); });
