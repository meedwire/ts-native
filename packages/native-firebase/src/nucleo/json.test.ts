import "../testing/native-modules.ts";
import { expect, test } from "bun:test";
import type { Json } from "./json.ts";
const { escreverJson, lerJson, lerUmPorVez } = await import("./json.ts");
const { codificarBase64, decodificarBase64 } = await import("./base64.ts");

const comum = (v: Json): unknown => (v instanceof Map ? Object.fromEntries([...v].map(([nome, item]) => [nome, comum(item)])) : Array.isArray(v) ? v.map(comum) : v);

test("lê e escreve o mesmo que o JSON da linguagem", () => {
  for (const t of [`{"a":[1,-2.5e3,true,false,null,"é 😀 \\ud83d\\ude00 \\u00e9 \\n \\" \\\\ \\/ \\t"],"b":{},"c":[],"":{"x":[[]]}}`, ` [ 1 , { "a" : 2 } ] `, `"só texto"`, "0", "-0.5", `{"a":1,"a":2}`]) {
    expect(comum(lerJson(t))).toEqual(JSON.parse(t));
    expect(JSON.parse(escreverJson(lerJson(t)))).toEqual(JSON.parse(t));
  }
});

test("recusa o que não é JSON", () => {
  for (const t of ["", "{", "[1,", "[1 2]", `{"a"}`, `"aberta`, `"\\x"`, `"\\u12"`, "tru", "[1]x", `"a\nb"`]) expect(() => lerJson(t)).toThrow();
});

test("um campo pode ficar como texto, conferido", () => {
  const texto = ` { "name" : "n" , "fields" : { "a" : { "stringValue" : "x\\"}é" } , "l" : [ 1 , { } ] } , "t" : 1 } `, lido = lerJson(texto, "fields"), campos = lido instanceof Map ? lido.get("fields") : undefined;
  expect(JSON.parse(typeof campos === "string" ? campos : "")).toEqual(JSON.parse(texto).fields);
  for (const t of [`{"fields":{"a":1}`, `{"fields":{"a" 1}}`, `{"fields":{"a":[1 2]}}`, `{"fields":{"a":tru}}`]) expect(() => lerJson(t, "fields")).toThrow();
});

test("uma lista item a item", () => {
  const proximo = lerUmPorVez(` [ {"a":[1,2]} , [ ] , null , "x,]" ] `), itens: unknown[] = [];
  for (let item = proximo(); item !== undefined; item = proximo()) itens.push(comum(item));
  expect(itens).toEqual([{ a: [1, 2] }, [], null, "x,]"]);
});

test("base64 de qualquer tamanho", () => {
  for (let tamanho = 0; tamanho < 70; tamanho++) {
    const binario = String.fromCharCode(...Array.from({ length: tamanho }, (_, i) => (i * 97 + tamanho) & 255));
    expect(codificarBase64(binario)).toBe(btoa(binario));
    expect(decodificarBase64(codificarBase64(binario))).toBe(binario);
  }
});
