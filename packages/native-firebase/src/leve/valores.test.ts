import "../testing/native-modules.ts";
import { describe, expect, test } from "bun:test";
const { arrayUnion, codificar, comparar, decodificarCampo, decodificarCampos, deleteField, Endereco, escapar, GeoPoint, increment, lerInstante, recolher, serverTimestamp, Timestamp } = await import("./valores.ts");
const { escreverJson } = await import("../nucleo/json.ts");

const fio = (valor: unknown): unknown => JSON.parse(escreverJson(codificar(valor, "x")));

describe("do app para o servidor, e de volta", () => {
  test("cada tipo", () => {
    expect(fio(null)).toEqual({ nullValue: null });
    expect(fio(7)).toEqual({ integerValue: "7" });
    expect(fio(-0)).toEqual({ doubleValue: 0 });
    expect(fio(1.5)).toEqual({ doubleValue: 1.5 });
    expect(fio(Number.NaN)).toEqual({ doubleValue: "NaN" });
    expect(fio(-Infinity)).toEqual({ doubleValue: "-Infinity" });
    expect(fio(new Date("2026-02-28T23:59:59.250Z"))).toEqual({ timestampValue: "2026-02-28T23:59:59.250000000Z" });
    expect(fio(new Endereco("projects/p/databases/(default)/documents/a/b"))).toEqual({ referenceValue: "projects/p/databases/(default)/documents/a/b" });
    expect(fio([1, "a"])).toEqual({ arrayValue: { values: [{ integerValue: "1" }, { stringValue: "a" }] } });
  });
  test("ida e volta", () => {
    const dado = { nome: "Ação 😀", preco: 12.5, quantos: 3, aberta: true, nada: null, lista: [1, { a: "b" }, []], mapa: { "com espaço": { fundo: -1 } }, quando: new Timestamp(1_798_502_400, 123_456_789), onde: new GeoPoint(-23.5, 0), infinito: Infinity };
    const campos = Object.entries(dado).map(([nome, valor]) => `${JSON.stringify(nome)}:${escreverJson(codificar(valor, nome))}`).join();
    expect(decodificarCampos(`{${campos}}`, (nome) => nome)).toEqual(dado);
    expect(decodificarCampo(`{${campos}}`, ["mapa", "com espaço", "fundo"], (nome) => nome)).toBe(-1);
    expect(decodificarCampo(`{${campos}}`, ["mapa", "outro"], (nome) => nome)).toBeUndefined();
    expect(decodificarCampo(`{${campos}}`, ["nome", "dentro"], (nome) => nome)).toBeUndefined();
  });
  test("o que o Firestore não guarda é recusado, com o nome do campo", () => {
    expect(() => codificar(undefined, "total")).toThrow("campo total");
    expect(() => codificar({ a: { b: () => 1 } }, "x")).toThrow("campo x.a.b");
    expect(() => codificar([serverTimestamp()], "x")).toThrow("não valem dentro de lista");
    expect(() => new GeoPoint(91, 0)).toThrow("latitude");
  });
});

test("uma gravação separa o que tem valor, o que o servidor calcula e o que sai", () => {
  const coleta = { folhas: [], calculados: [], apagados: [], soma: false };
  const campos = recolher({ a: 1, "b c": { d: serverTimestamp(), e: deleteField() }, n: increment(2), l: arrayUnion("x") }, "r", coleta);
  expect(coleta.folhas).toEqual(["r.a"]);
  expect(coleta.apagados).toEqual(["r.`b c`.e"]);
  expect(coleta.calculados.map((um) => JSON.parse(escreverJson(um)))).toEqual([
    { fieldPath: "r.`b c`.d", setToServerValue: "REQUEST_TIME" }, { fieldPath: "r.n", increment: { integerValue: "2" } }, { fieldPath: "r.l", appendMissingElements: { values: [{ stringValue: "x" }] } },
  ]);
  expect(coleta.soma).toBe(true);
  expect(JSON.parse(escreverJson(campos ?? null))).toEqual({ mapValue: { fields: { a: { integerValue: "1" }, "b c": { mapValue: { fields: {} } } } } });
  expect(escapar("a`b\\c")).toBe("`a\\`b\\\\c`");
});

test("datas: com e sem fração, antes de 1970 e em ano bissexto", () => {
  expect(lerInstante("2026-12-25T10:00:00.5Z")).toEqual(new Timestamp(Date.UTC(2026, 11, 25, 10) / 1000, 500_000_000));
  for (const iso of ["1969-12-31T23:59:59.000Z", "2000-02-29T12:00:00.000Z", "2100-03-01T00:00:00.000Z", "0001-01-01T00:00:00.000Z"]) {
    expect(lerInstante(iso.replace(".000", "")).toMillis()).toBe(Date.parse(iso));
    expect(fio(new Date(iso))).toEqual({ timestampValue: iso.replace(".000", ".000000000") });
  }
});

test("a ordem entre tipos é a do Firestore", () => {
  const emOrdem = [null, false, true, -1, 2, new Timestamp(1, 0), new Timestamp(1, 5), "a", "b", new Endereco("x"), new GeoPoint(1, 2)];
  expect([...emOrdem].reverse().sort(comparar)).toEqual(emOrdem);
});
