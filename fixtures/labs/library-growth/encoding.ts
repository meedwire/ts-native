import { Buffer } from "native:buffer";
import { parse, stringify } from "native:querystring";
import "native:string";
import { URL, URLSearchParams } from "native:url";
import { format } from "native:util";
import { run, type Case } from "./measure.ts";
import { accented, commas, words } from "./inputs.ts";

function query(n: number): string {
  const list: string[] = [];
  for (let i = 0; i < n; i++) list.push("k" + i + "=a+b%20" + i);
  return list.join("&");
}

/** One value with many spaces and escapes. */
function longValue(n: number): string {
  return "q=" + "a+%C3%A7".repeat(n);
}

const cases: Case[] = [
  { name: "textencoder.encode", start: 4000, most: 512000, make: (n) => { const text = accented(n); return () => new TextEncoder().encode(text).length; } },
  { name: "textdecoder.decode-ascii", start: 250, most: 64000, make: (n) => { const bytes = new TextEncoder().encode(commas(n)); return () => new TextDecoder().decode(bytes).length; } },
  { name: "textdecoder.decode-accented", start: 250, most: 64000, make: (n) => { const bytes = new TextEncoder().encode(accented(n)); return () => new TextDecoder().decode(bytes).length; } },
  { name: "buffer.from-text", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => Buffer.from(text).length; } },
  { name: "buffer.toString-utf8-ascii", start: 250, most: 64000, make: (n) => { const bytes = Buffer.from(commas(n)); return () => bytes.toString().length; } },
  { name: "buffer.toString-utf8-accented", start: 250, most: 64000, make: (n) => { const bytes = Buffer.from(accented(n)); return () => bytes.toString("utf8").length; } },
  { name: "buffer.toString-latin1", start: 250, most: 64000, make: (n) => { const bytes = Buffer.from(accented(n)); return () => bytes.toString("latin1").length; } },
  { name: "buffer.toString-utf16le", start: 250, most: 64000, make: (n) => { const bytes = Buffer.from(accented(n), "utf16le"); return () => bytes.toString("utf16le").length; } },
  { name: "buffer.toString-hex", start: 250, most: 64000, make: (n) => { const bytes = Buffer.from(commas(n)); return () => bytes.toString("hex").length; } },
  { name: "buffer.toString-base64", start: 250, most: 64000, make: (n) => { const bytes = Buffer.from(commas(n)); return () => bytes.toString("base64").length; } },
  { name: "buffer.from-hex", start: 250, most: 64000, make: (n) => { const text = Buffer.from(commas(n)).toString("hex"); return () => Buffer.from(text, "hex").length; } },
  { name: "buffer.from-base64", start: 250, most: 64000, make: (n) => { const text = Buffer.from(commas(n)).toString("base64"); return () => Buffer.from(text, "base64").length; } },
  { name: "buffer.concat-many", start: 500, most: 128000, make: (n) => { const list: Buffer[] = []; for (let i = 0; i < n; i++) list.push(Buffer.from("item-" + i)); return () => Buffer.concat(list).length; } },
  { name: "uri.encodeURIComponent", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => encodeURIComponent(text).length; } },
  { name: "uri.decodeURIComponent", start: 250, most: 64000, make: (n) => { const text = encodeURIComponent(accented(n)); return () => decodeURIComponent(text).length; } },
  { name: "uri.encodeURI", start: 250, most: 64000, make: (n) => { const text = accented(n); return () => encodeURI(text).length; } },
  { name: "querystring.parse-many", start: 250, most: 32000, make: (n) => { const text = query(n); return () => Object.keys(parse(text, "&", "=", { maxKeys: 0 })).length; } },
  { name: "querystring.parse-long-value", start: 8000, most: 64000, make: (n) => { const text = longValue(n); return () => Object.keys(parse(text)).length; } },
  { name: "querystring.stringify-list", start: 250, most: 64000, make: (n) => { const list = words(n); return () => stringify({ item: list }).length; } },
  { name: "urlsearchparams.parse", start: 250, most: 32000, make: (n) => { const text = query(n); return () => new URLSearchParams(text).size; } },
  { name: "urlsearchparams.parse-long-value", start: 250, most: 64000, make: (n) => { const text = longValue(n); return () => new URLSearchParams(text).size; } },
  { name: "urlsearchparams.append-toString", start: 250, most: 32000, make: (n) => { const list = words(n); return () => { const params = new URLSearchParams(); for (const one of list) params.append("item", one); return params.toString().length; }; } },
  { name: "url.parse-long-path", start: 250, most: 64000, make: (n) => { const text = "https://exemplo.test/" + words(n).join("/") + "?q=1"; return () => new URL(text).pathname.length; } },
  { name: "util.format-long", start: 250, most: 64000, make: (n) => { const text = "%".repeat(n * 2) + words(n).join(" "); return () => format(text, 1).length; } },
];
run(cases);
