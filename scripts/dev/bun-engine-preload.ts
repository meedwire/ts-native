/**
 * Preload do Bun para rodar o motor de UI (ts-native-ui*) SEM compilar: `bun --preload scripts/dev/bun-engine-preload.ts <arquivo>`
 * ou `bun test --preload ...`. Usa `Bun.plugin` (vale em `bun run` e em `bun test`), nao `mock.module`.
 *
 * O que faz:
 *  1. modulos virtuais `native:*` (console, map, string, mem, performance, ts) com a semantica do JS;
 *  2. baixa o JSX reativo como o compilador (`bun-jsx-reactive.ts`): `{x.get()}` em elemento intrinseco vira `reactive(() => ...)`;
 *  3. resolve os pacotes `ts-native-ui*` por NOME para o `src/` do monorepo (nao ha link de workspace para todos) e
 *     `react/jsx-runtime` + `react/jsx-dev-runtime` para o jsx-runtime do motor (o Bun injeta esses nomes no JSX).
 *
 * `__ntsc_number_normalize_int_native` e IDENTIDADE (nunca `| 0`: truncaria valores fracionarios).
 * Diferencas conhecidas Bun x nativo estao em `scripts/dev/bun-engine-native-only.json`.
 */
import { plugin } from "bun";
import { Buffer } from "node:buffer";
import { createHash, createHmac, createSign, createVerify, randomBytes, timingSafeEqual } from "node:crypto";
import * as fs from "node:fs";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import * as https from "node:https";
import * as path from "node:path";
import { dirname, resolve } from "node:path";
import { keep, kept, removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const PACKAGES = resolve(import.meta.dir, "../../packages");

// Ordem nao importa aqui (so nome -> arquivo); o jsx-runtime fica fora do mapa por nome e entra no onResolve de react/*.
// Ordem importa: dependencias primeiro (cada modulo ja importa os anteriores PELO NOME). O jsx-runtime entra logo apos `ts-native-ui`.
const ENGINE_MODULES: ReadonlyArray<readonly [string, string]> = [
  ["@meedwire/ts-native-ui", "./ts-native-ui/src/index.ts"],
  ["@meedwire/ts-native-ui/jsx-runtime", "./ts-native-ui/src/jsx-runtime.ts"],
  // By name too: an app with its own copy of the package in `node_modules` would have a second router, with an address of its own.
  ["@meedwire/ts-native-ui/router", "./ts-native-ui/src/router.ts"],
  ["@meedwire/ts-native-ui/windows", "./ts-native-ui/src/windows.ts"],
  ["@meedwire/ts-native-ui/windows-in-page", "./ts-native-ui/src/windows-in-page.ts"],
  ["@meedwire/ts-native-ui/route-windows", "./ts-native-ui/src/route-windows.ts"],
  ["@meedwire/ts-native-ui/route-modals", "./ts-native-ui/src/route-modals.ts"],
  ["@meedwire/ts-native-ui/app-routes", "./ts-native-ui/src/app-routes.ts"],
  ["@meedwire/ts-native-ui/route-cards", "./ts-native-ui/src/route-cards.ts"],
  ["@meedwire/ts-native-ui-css", "./ts-native-ui-css/src/index.ts"],
  ["@meedwire/ts-native-ui-engine", "./ts-native-ui-engine/src/index.ts"],
  ["@meedwire/ts-native-ui-test/scene-api", "./ts-native-ui-test/src/scene.ts"],
  ["@meedwire/ts-native-ui-test", "./ts-native-ui-test/src/scene.ts"],
];

// Tipo do valor JSON so para o intrinseco de "tipo de valor" (a semantica vem de VALUE_ABI): 0 undefined, 1 null, 2 bool, 3 int,
// 4 string, 5 double, 6 objeto, 7 array, 8 funcao.
function jsonValueKind(v: unknown): number {
  if (v === undefined) return 0;
  if (v === null) return 1;
  if (typeof v === "boolean") return 2;
  if (typeof v === "number") return Number.isInteger(v) ? 3 : 5;
  if (typeof v === "string") return 4;
  if (Array.isArray(v)) return 7;
  if (typeof v === "function") return 8;
  return 6;
}

// Unico ponto de tipagem frouxa: o intrinseco le uma propriedade de um valor JSON arbitrario.
function jsonPlainGetProperty(v: unknown, key: string): unknown {
  if (typeof v !== "object" || v === null) return undefined;
  return Reflect.get(v, key);
}

// Memoria crua do `native:mem`: um bloco linear. O endereco 0 nunca e entregue (como no nativo).
// Do tamanho que cabe em i32: ha testes que carregam o motor mais de uma vez, e so as paginas tocadas ocupam memoria.
const LINEAR = new DataView(new ArrayBuffer(0x7fff0000));
const LINEAR_BYTES = new Uint8Array(LINEAR.buffer), LINEAR_I32 = new Int32Array(LINEAR.buffer), LINEAR_F32 = new Float32Array(LINEAR.buffer);
// O motor vive de palavras de 32 bits alinhadas: por aqui elas nao passam pelo DataView, que o Bun nem sempre embute (metade do tempo de uma volta
// longa pelas paginas). As outras, e um endereco fora do bloco, que e erro, vao por ele.
const isWord = (at: number): boolean => (at & 3) === 0 && at >>> 0 < LINEAR_BYTES.length;
let linearTop = 4096;
function linearReserve(bytes: number): number {
  const at = linearTop;
  linearTop += Math.ceil(bytes / 4096) * 4096;
  if (linearTop > LINEAR_BYTES.length) throw new Error("bun-engine: memoria crua esgotada");
  return at;
}
// Um typed array mora fora do bloco: `mem.bytes` da a ele um endereco acima de FAR, com os 32 bits baixos fora do alcance de `isWord`. Valem os
// ultimos 256 pedidos, e o endereco so serve enquanto a tabela esta em uso, como no nativo.
const FAR = 2 ** 32 + 2 ** 31, VIEWS = 256;
const views: DataView[] = [];
let viewsGiven = 0;
function addressOfView({ buffer, byteOffset, byteLength }: ArrayBufferView): number {
  const at = viewsGiven++ % VIEWS;
  views[at] = new DataView(buffer, byteOffset, byteLength);
  return FAR + at * 2 ** 32;
}
const viewAt = (p: number): DataView => p < FAR ? LINEAR : views[Math.floor(p / 2 ** 32) - 1]!;
const inView = (at: number): number => at < FAR ? at : at % 2 ** 32 - 2 ** 31;
const bytesAt = (p: number, bytes: number): Uint8Array => {
  const { buffer, byteOffset } = viewAt(p);
  return new Uint8Array(buffer, byteOffset + inView(p), bytes);
};
const NATIVE_MEM = {
  readU8: (p: number, o = 0) => viewAt(p).getUint8(inView(p + o)),
  readI8: (p: number, o = 0) => viewAt(p).getInt8(inView(p + o)),
  readU16: (p: number, o = 0) => viewAt(p).getUint16(inView(p + o), true),
  readI16: (p: number, o = 0) => viewAt(p).getInt16(inView(p + o), true),
  readU32: (p: number, o = 0) => viewAt(p).getUint32(inView(p + o), true),
  readI32: (p: number, o = 0) => isWord(p + o) ? LINEAR_I32[(p + o) >> 2]! : viewAt(p).getInt32(inView(p + o), true),
  readF32: (p: number, o = 0) => isWord(p + o) ? LINEAR_F32[(p + o) >> 2]! : viewAt(p).getFloat32(inView(p + o), true),
  readF64: (p: number, o = 0) => viewAt(p).getFloat64(inView(p + o), true),
  writeU8: (p: number, o: number, v: number) => viewAt(p).setUint8(inView(p + o), v),
  writeI8: (p: number, o: number, v: number) => viewAt(p).setInt8(inView(p + o), v),
  writeU16: (p: number, o: number, v: number) => viewAt(p).setUint16(inView(p + o), v, true),
  writeI16: (p: number, o: number, v: number) => viewAt(p).setInt16(inView(p + o), v, true),
  writeU32: (p: number, o: number, v: number) => viewAt(p).setUint32(inView(p + o), v, true),
  writeI32: (p: number, o: number, v: number) => { if (isWord(p + o)) LINEAR_I32[(p + o) >> 2] = v; else viewAt(p).setInt32(inView(p + o), v, true); },
  writeF32: (p: number, o: number, v: number) => { if (isWord(p + o)) LINEAR_F32[(p + o) >> 2] = v; else viewAt(p).setFloat32(inView(p + o), v, true); },
  writeF64: (p: number, o: number, v: number) => viewAt(p).setFloat64(inView(p + o), v, true),
  readUsize: (p: number, o = 0) => Number(viewAt(p).getBigUint64(inView(p + o), true)),
  writeUsize: (p: number, o: number, v: number) => viewAt(p).setBigUint64(inView(p + o), BigInt(v), true),
  copy: (to: number, from: number, bytes: number) => { if (to >= FAR || from >= FAR) bytesAt(to, bytes).set(bytesAt(from, bytes)); else LINEAR_BYTES.copyWithin(to, from, from + bytes); },
  fill: (p: number, byte: number, bytes: number) => { LINEAR_BYTES.fill(byte, p, p + bytes); },
  wordBytes: () => 8,
  addr: (p: number) => p,
  bytes: addressOfView,
};
// So o `mmap` anonimo, que e o que o motor usa para reservar as tabelas. O que o app chama do sistema dele (JNI) devolve 0.
const NATIVE_FOREIGN = {
  table: () => ({ fn: () => () => 0 }),
  lib: () => ({
    fn: (name: string) => name === "mmap" ? (_at: number, bytes: number) => linearReserve(bytes) : () => 0,
  }),
};

// Os metodos de byte de native:string (`byteLength`, `byteAt`, `byteSlice`, `byteIndexOf`, `byteLastIndexOf`) contam bytes UTF-8.
// Guarda os ultimos textos ja codificados.
const encodedTexts = new Map<string, Uint8Array>();
const utf8 = new TextEncoder();
function encodedText(text: string): Uint8Array {
  let bytes = encodedTexts.get(text);
  if (bytes === undefined) {
    if (encodedTexts.size > 4096) encodedTexts.clear();
    bytes = utf8.encode(text);
    encodedTexts.set(text, bytes);
  }
  return bytes;
}
Object.defineProperty(String.prototype, "byteLength", { configurable: true, get(this: string) { return encodedText(String(this)).length; } });
Object.defineProperty(String.prototype, "byteAt", { configurable: true, value(this: string, i: number) { return encodedText(String(this))[i] ?? NaN; } });
// Um texto do Bun nao guarda byte solto: um corte no meio de um caractere, que o nativo aceita, aqui e erro e nao texto trocado.
const wholeText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
Object.defineProperty(String.prototype, "byteSlice", { configurable: true, value(this: string, start?: number, end?: number) {
  const part = encodedText(String(this)).subarray(start, end);
  try { return wholeText.decode(part); } catch { throw new Error(`byteSlice(${start}, ${end}) cuts a character of "${this}": the compiled program keeps the loose bytes, Bun cannot`); }
} });
// The position as String takes it: before the start is the start, and none is none.
Object.defineProperty(String.prototype, "byteIndexOf", { configurable: true, value(this: string, search: string, position = 0) {
  return Buffer.from(encodedText(String(this))).indexOf(encodedText(search), Math.max(0, position));
} });
Object.defineProperty(String.prototype, "byteLastIndexOf", { configurable: true, value(this: string, search: string, position = Infinity) {
  const bytes = Buffer.from(encodedText(String(this))), last = bytes.length - encodedText(search).length;
  return last < 0 ? -1 : search === "" ? Math.min(last, Math.max(0, position)) : bytes.lastIndexOf(encodedText(search), Math.min(last, Math.max(0, position)));
} });

// `native:threads` in one thread: the same answers, in the same order, later than who asked.
async function inTurn<T, R>(items: readonly T[], work: (item: T, index: number) => R | Promise<R>, options: { signal?: AbortSignal } = {}): Promise<R[]> {
  const out: R[] = [];
  for (const [index, item] of items.entries()) {
    await new Promise<void>((done) => { setImmediate(done); });
    options.signal?.throwIfAborted();
    out.push(await work(item, index));
  }
  return out;
}
const NATIVE_THREADS = {
  parallel: inTurn,
  background: async <R>(work: () => R | Promise<R>, options: { signal?: AbortSignal } = {}): Promise<R> => (await inTurn([0], work, options))[0]!,
};

const NATIVE_MODULES: Record<string, Record<string, unknown>> = {
  "native:string": {},
  "native:console": { console },
  // Here nobody puts the reader of a call's `T`: the text is read without a check, as `JSON.parse<T>` is.
  "native:json": { JSON, jsonReader: (read?: (text: string) => unknown) => read ?? ((text: string): unknown => JSON.parse(text)) },
  "native:crypto": { createHash, createHmac, createSign, createVerify, randomBytes, timingSafeEqual },
  "native:buffer": { Buffer },
  "native:date": { Date },
  "native:threads": NATIVE_THREADS,
  "native:map": { Map },
  "native:set": { Set },
  "native:mem": { mem: NATIVE_MEM },
  "native:ffi": { foreign: NATIVE_FOREIGN },
  "native:performance": { performance },
  "native:fs": { ...fs },
  "native:http": { ...http },
  "native:https": { ...https },
  "native:path": { ...path },
  "native:process": { default: process },
  "native:timers": { setTimeout, clearTimeout, setInterval, clearInterval },
  "native:ts": {
    __ntsc_string_from_code_unit_native: (c: number) => String.fromCharCode(c),
    __ntsc_json_plain_get_property_api: jsonPlainGetProperty,
    __ntsc_json_object_keys_api: Object.keys,
    __ntsc_json_value_kind_api: jsonValueKind,
    __ntsc_number_add_native: (a: number, b: number) => a + b,
    __ntsc_number_div_native: (a: number, b: number) => a / b,
    __ntsc_number_mul_native: (a: number, b: number) => a * b,
    __ntsc_number_sub_native: (a: number, b: number) => a - b,
    __ntsc_number_ge_native: (a: number, b: number) => a >= b,
    __ntsc_number_gt_native: (a: number, b: number) => a > b,
    __ntsc_number_le_native: (a: number, b: number) => a <= b,
    __ntsc_number_lt_native: (a: number, b: number) => a < b,
    __ntsc_number_normalize_int_native: (a: number) => a,
  },
};

plugin({
  name: "ts-native-ui-bun-engine",
  setup(build) {
    for (const [name, exports] of Object.entries(NATIVE_MODULES)) {
      build.module(name, () => ({ exports, loader: "object" }));
    }
  },
});

// `localStorage` e `sessionStorage` do `native-app`, os dois em memoria: aqui nao ha app, nem pasta dele. Vale para o nome solto de uma pagina e para quem importa.
const { SessionStorage, sessionStorage } = await import(resolve(PACKAGES, "native-app/src/session-storage.ts")), localStorage = new SessionStorage();
Object.assign(globalThis, { localStorage, sessionStorage });
plugin({ name: "ts-native-ui-bun-web-storage", setup(build) { build.module("@meedwire/native-app/local-storage", () => ({ exports: { localStorage }, loader: "object" })); } });

// Cada pacote do motor vira modulo virtual PELO NOME (nao ha link de workspace para todos e o `onResolve` do Bun nao pega nome nu).
// Registrar um a um, na ordem, e o que deixa o proximo importar o anterior pelo nome.
let jsxRuntime: Record<string, unknown> = {};
for (const [name, rel] of ENGINE_MODULES) {
  const loaded: Record<string, unknown> = await import(resolve(PACKAGES, rel));
  if (name === "@meedwire/ts-native-ui/jsx-runtime") jsxRuntime = loaded;
  plugin({ name: `ts-native-ui-bun:${name}`, setup(build) {
      build.module(name, () => ({ exports: loaded, loader: "object" }));
    },
  });
}
// O Bun injeta `react/jsx-runtime` (ou `react/jsx-dev-runtime`, em `bun test`) no JSX: mesma instancia do jsx-runtime do motor.
plugin({
  name: "ts-native-ui-bun-jsx",
  setup(build) {
    build.module("react/jsx-runtime", () => ({ exports: jsxRuntime, loader: "object" }));
    build.module("react/jsx-dev-runtime", () => ({ exports: { ...jsxRuntime, jsxDEV: jsxRuntime.jsx }, loader: "object" }));
  },
});

// Mesma baixa de JSX do compilador para `{signal.get()}`; so arquivos `.tsx` que contem `.get(` passam pelo parser do TypeScript, e so na primeira
// vez: carregar o parser era a maior parte do tempo de uma fixture. A resposta depende do texto, do lugar dele, de quem baixa e do que cada
// pacote declara (`nativeCompiler.jsxReactiveChildren`).
let loweredBy = "";
function lowered(path: string, text: string): string {
  if (loweredBy === "") {
    const hash = createHash("sha1").update(Bun.version);
    const makers = [resolve(import.meta.dir, "bun-jsx-reactive.ts"), ...["tsx", "workspace-modules"].map((name) => resolve(PACKAGES, `ts-native-compiler/src/pipeline/${name}.ts`))];
    const manifests = readdirSync(PACKAGES).sort().map((name) => resolve(PACKAGES, name, "package.json")).filter((file) => existsSync(file));
    for (const file of [...makers, ...manifests]) hash.update(readFileSync(file));
    loweredBy = hash.digest("hex");
  }
  return kept("bun-jsx", createHash("sha1").update(`${loweredBy}\0${path}\0${text}`).digest("hex"));
}
plugin({
  name: "ts-native-ui-bun-jsx-reactive",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/ }, async (args) => {
      const text = await Bun.file(args.path).text();
      if (!text.includes(".get(")) return { contents: text, loader: "tsx" };
      const place = lowered(args.path, text);
      if (existsSync(place)) return { contents: readFileSync(place, "utf8"), loader: "tsx" };
      const { bunLowerReactiveJsx } = await import("./bun-jsx-reactive.ts");
      const contents = bunLowerReactiveJsx(args.path, text) ?? text, folder = scratchFolder("bun-jsx"), made = resolve(folder, "text");
      writeFileSync(made, contents);
      keep(made, place);
      removeScratch(folder);
      return { contents, loader: "tsx" };
    });
  },
});

// A component of the system has a file for each one (`calendar.macos.ts`) and none of its own name. Here there is no system: it is a box.
const SYSTEMS = ["macos", "android", "windows"];
plugin({
  name: "ts-native-ui-bun-system-files",
  setup(build) {
    build.onResolve({ filter: /^\.{1,2}\/.*\/native\/[\w-]+$/ }, (args) => {
      const path = resolve(dirname(args.importer), args.path);
      if (existsSync(`${path}.ts`) || existsSync(`${path}.tsx`)) return undefined;
      const own = SYSTEMS.map((system) => `${path}.${system}.ts`).find((file) => existsSync(file));
      return own === undefined ? undefined : { path: own, namespace: "system-file" };
    });
    build.onLoad({ filter: /.*/, namespace: "system-file" }, (args) => {
      const names = [...readFileSync(args.path, "utf8").matchAll(/^export const (\w+) = nativeView\(/gm)].map((found) => found[1]!);
      const box = (props: Record<string, unknown>): unknown => {
        const make = jsxRuntime.jsx;
        if (typeof make !== "function") throw new Error("bun-engine: jsx-runtime is not loaded");
        return make("native", { id: props.id, className: props.className, style: props.style });
      };
      return { exports: Object.fromEntries(names.map((name) => [name, box])), loader: "object" };
    });
  },
});
