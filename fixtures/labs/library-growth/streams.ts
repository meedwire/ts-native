import { Buffer } from "native:buffer";
import crypto from "native:crypto";
import { EventEmitter } from "native:events";
import { Readable } from "native:stream";
import "native:string";
import { run, type Case } from "./measure.ts";
import { commas, words } from "./inputs.ts";

// The only cipher of native:crypto today.
const key = Buffer.alloc(16, 7);
const iv = Buffer.alloc(12, 3);

function chunks(n: number): Buffer[] {
  const list: Buffer[] = [];
  for (let i = 0; i < n; i++) list.push(Buffer.from("item-" + i + ";"));
  return list;
}

const cases: Case[] = [
  { name: "crypto.hash-many-updates", start: 250, most: 64000, make: (n) => { const list = words(n); return () => { const hash = crypto.createHash("sha256"); for (const one of list) hash.update(one); return hash.digest("hex").length; }; } },
  { name: "crypto.hash-one-long-text", start: 500, most: 128000, make: (n) => { const text = commas(n).repeat(8); return () => crypto.createHash("sha256").update(text).digest("base64").length; } },
  { name: "crypto.hmac-one-long-text", start: 500, most: 128000, make: (n) => { const text = commas(n).repeat(8); return () => crypto.createHmac("sha256", "chave").update(text).digest("hex").length; } },
  { name: "crypto.cipher-one-long-text", start: 100, most: 16000, make: (n) => { const text = commas(n); return () => { const cipher = crypto.createCipheriv("aes-128-gcm", key, iv); return (cipher.update(text, "utf8", "hex") + cipher.final("hex")).length; }; } },
  { name: "crypto.cipher-many-updates", start: 1600, most: 32000, make: (n) => { const list = words(n); return () => { const cipher = crypto.createCipheriv("aes-128-gcm", key, iv); let total = 0; for (const one of list) total += cipher.update(one, "utf8", "hex").length; return total + cipher.final("hex").length; }; } },
  { name: "crypto.decipher-to-text", start: 100, most: 16000, make: (n) => { const cipher = crypto.createCipheriv("aes-128-gcm", key, iv); const secret = cipher.update(commas(n), "utf8", "base64") + cipher.final("base64"); const tag = cipher.getAuthTag(); return () => { const back = crypto.createDecipheriv("aes-128-gcm", key, iv); back.setAuthTag(tag); return (back.update(secret, "base64", "utf8") + back.final("utf8")).length; }; } },
  { name: "crypto.randomBytes-hex", start: 500, most: 32000, make: (n) => () => crypto.randomBytes(n * 8).toString("hex").length },
  { name: "stream.read-all-buffers", start: 250, most: 64000, make: (n) => { const list = chunks(n); return () => { const stream = new Readable({ read() {} }); for (const one of list) stream.push(one); const all: unknown = stream.read(); return all instanceof Buffer ? all.length : 1; }; } },
  { name: "stream.read-all-texts", start: 250, most: 64000, make: (n) => { const list = words(n); return () => { const stream = new Readable({ read() {} }); stream.setEncoding("utf8"); for (const one of list) stream.push(one); const all: unknown = stream.read(); return typeof all === "string" ? all.length : 1; }; } },
  { name: "stream.setEncoding-after-push", start: 4000, most: 64000, make: (n) => { const list = words(n); return () => { const stream = new Readable({ read() {} }); for (const one of list) stream.push(one); stream.setEncoding("utf8"); return stream.readableLength; }; } },
  { name: "stream.read-fixed-pieces", start: 250, most: 64000, make: (n) => { const list = chunks(n); return () => { const stream = new Readable({ read() {} }); for (const one of list) stream.push(one); let total = 0; let piece: unknown = stream.read(16); while (piece instanceof Buffer) { total += piece.length; piece = stream.read(16); } return total; }; } },
  { name: "events.emit-many", start: 1000, most: 256000, make: (n) => () => { const emitter = new EventEmitter(); let total = 0; emitter.on("data", (value: number) => { total += value; }); for (let i = 0; i < n; i++) emitter.emit("data", 1); return total; } },
];
run(cases);
