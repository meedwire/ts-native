/** `Intl.Collator`, with the ñ of Spanish, and `Intl.DisplayNames` of countries, currencies and languages: the answers of Node. */
import { console } from "native:console";
import "native:string";

const names = ["Zé", "Ñandú", "ana", "Ana", "Ágata", "nube", "Núñez", "Nunez", "ñu", "n\u0303a", "n\u0303z", "Nz", "ñ\u0301", "n\u0323\u0303", "ń", "oso", "Ç", "ce", "chá", "cz", "llama", "luz", "mesa 10", "mesa 2", "Mesa 02", "日本", "🍺", ""];
const orders: [string, Intl.Collator][] = [
  ["pt-BR", new Intl.Collator("pt-BR")], ["pt-BR base numeric", new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true })], ["en-US accent", new Intl.Collator("en-US", { sensitivity: "accent" })],
  ["es", new Intl.Collator("es")], ["es base", new Intl.Collator("es", { sensitivity: "base" })], ["es case numeric", Intl.Collator("es", { sensitivity: "case", numeric: true })],
];
for (const [name, order] of orders) {
  let all = "";
  for (const one of names) for (const other of names) all += "<=>".charAt(Math.sign(order.compare(one, other)) + 1);
  console.log(name + ": " + names.slice().sort(order.compare).join(" ; ") + " " + all + " " + String(order.compare === order.compare));
}
console.log(names.slice().sort((one, other) => one.localeCompare(other, "es", { numeric: true })).join(" ; "));
function inOrder(list: readonly string[], locale: "pt-BR" | "es"): string {
  return list.slice().sort(new Intl.Collator(locale).compare).join(" ; ");
}
console.log(inOrder(["ño", "nz", "o"], "es") + " | " + inOrder(["ño", "nz", "o"], "pt-BR"));

function show(name: string, list: readonly Intl.DisplayNames[], codes: readonly string[]): void {
  for (const code of codes) {
    let said = name + " " + code + ":";
    for (const one of list) {
      try {
        said += " " + (one.of(code) ?? "undefined") + ";";
      } catch (error) {
        said += error instanceof RangeError ? " RangeError;" : " ?";
      }
    }
    console.log(said);
  }
}
show("region", [
  new Intl.DisplayNames("pt-BR", { type: "region" }), new Intl.DisplayNames("pt-PT", { type: "region" }), new Intl.DisplayNames("es", { type: "region", fallback: "none" }), new Intl.DisplayNames("en-GB", { type: "region" }),
], ["BR", "US", "PT", "MM", "CI", "419", "001", "UK", "XY", "999", "", "B", "BRA", "1", "B1"]);
show("currency", [
  new Intl.DisplayNames("pt-BR", { type: "currency" }), new Intl.DisplayNames("es", { type: "currency", fallback: "none" }), new Intl.DisplayNames("en-US", { type: "currency", fallback: "code" }),
], ["BRL", "brl", "USD", "EUR", "XXX", "ABC", "", "BR", "R$1", "BRLX"]);
show("language", [
  new Intl.DisplayNames("pt-BR", { type: "language" }), new Intl.DisplayNames("pt-PT", { type: "language" }), new Intl.DisplayNames("es", { type: "language", fallback: "none" }), new Intl.DisplayNames("en-US", { type: "language" }),
], [
  "pt", "PT", "pt-BR", "pt-br", "pt-PT", "en-US", "en-GB", "es-419", "es-MX", "zh", "zh-Hans", "zh-hant", "zh-Hant-TW", "zh-TW", "sr-Latn", "sr-Latn-RS", "my-MM", "por", "eng-US", "iw-IL", "sh", "sh-RS", "sh-Cyrl", "prs", "prs-IR", "swc", "gsw-CH", "fa-AF",
  "xx", "xx-BR", "pt-XY", "pt-Xyzw", "pt-Latn-XY", "abcde", "", "p", "abcd", "pt-", "pt-1", "pt_BR", "pt-BR-", "pt-BR-Latn", "pt-é", "abcdefghi",
]);
