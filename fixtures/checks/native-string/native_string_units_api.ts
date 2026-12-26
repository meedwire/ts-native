// Quem recebe ou devolve posicao de texto fora do ASCII conta em unidades UTF-16, e quem leva o texto para fora troca metade solta.
import "native:string";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import process from "native:process";
import { URL, URLSearchParams } from "native:url";
import { JSON } from "native:json";
import { spawnSync } from "native:child_process";
import { stringify } from "native:querystring";

const text = "ação 🙂 日本 ação";
const high = "🙂".charAt(0);

const word = /日(.)/.exec(text)!;
console.log("exec", word[0], word[1], word[0]!.length);
const every = /[ãç]+/g;
let hit = every.exec(text);
while (hit !== null) {
  console.log("g", every.lastIndex, hit[0]);
  hit = every.exec(text);
}
console.log("search", text.search(/日/), text.search(/nada/), text.search(/🙂/u));
console.log("replace", text.replace(/🙂/u, "<$&>"), text.replace(/ã/g, (found, at) => `[${found}${at}]`));
console.log("around", "é🙂x".replace(/🙂/u, "($`|$')"));
console.log("split", JSON.stringify(text.split(/\s/)), JSON.stringify("a🙂b".split(/(?:)/u)));
console.log("match", text.match(/ação/g)!.join("|"));
for (const found of text.matchAll(/a(ç)/g)) console.log("all", found[0], found[1]);
const sticky = /日/y;
sticky.lastIndex = 8;
console.log("sticky", sticky.test(text), sticky.lastIndex);
console.log("empty", JSON.stringify("é🙂".replace(/(?:)/gu, "-")));

interface Pessoa {
  ção: string;
  日: number;
  nome: string;
}
const pessoa = JSON.parse<Pessoa>('{"ção":"é🙂","日":3,"nome":"José"}');
console.log("json", pessoa.ção, pessoa.日, pessoa.nome, pessoa.ção.length);
console.log(JSON.stringify(pessoa));

console.log("uri", encodeURIComponent(text), decodeURIComponent("%F0%9F%99%82%C3%A9").length);
try {
  console.log(encodeURIComponent("a" + high));
} catch (error) {
  if (error instanceof URIError) console.log("uri half", error.name, error.message);
}
console.log("url", new URL("http://x.y/é?q=" + high).href, new URLSearchParams([["k", high + "é"]]).toString());
console.log("query", stringify({ nome: "ação 🙂" }));
process.stdout.write("saida " + high + " " + text + "\n");
console.log("argv", spawnSync("/bin/echo", [high + text], { encoding: "utf8" }).stdout.trim());
console.log("latin1", Buffer.from("é", "latin1").length, Buffer.from([0xe9, 0x41]).toString("latin1").length);
console.log("buffer", Buffer.from(text).length, Buffer.from(text).toString().length, Buffer.byteLength(text), new TextDecoder().decode(new TextEncoder().encode(text)).length);
