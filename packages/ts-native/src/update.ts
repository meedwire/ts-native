/** `ts-native update`: o lado de quem publica. A chave que assina fica com a pessoa; o servidor so recebe o que ela assinou. */
import { createPrivateKey, createSign, generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { deflateRawSync } from "node:zlib";
import { makeDelta } from "@meedwire/native-updates/delta-make";
import type { Shipped } from "@meedwire/native-updates/launch";
import type { Count, Release, Summary } from "@meedwire/native-updates/ledger";
import type { Order, Signed, VersionFile } from "@meedwire/native-updates/orders";
import { compatibilityOf, platformOf } from "@meedwire/native-updates/platform";
import type { Detail } from "@meedwire/native-updates/serve";
import { flagBoolean, flagString, type ParsedArgs } from "./args.ts";
import { loadProject, type UpdateSettings } from "./project.ts";
import { type Fit, FIT, filesOf, sha256 } from "./update-build.ts";

const USAGE = `uso (dentro do projeto, com "updates" no ts-native.json):
  ts-native update keys <arquivo>        cria a chave que assina: guarde fora do repositorio; <arquivo>.pub vai no app e no servidor
  ts-native update publish [--platform=windows|android] [--percent=5] [--brake=20:0.1] [--no-return] [--from=<pasta de um instalador>] [--send]
                                         mostra o que iria; com --send, envia. --brake: pausa sozinho com 20 aparelhos e mais de 10% de falhas
  ts-native update status [versao]       quem baixou, instalou, falhou, voltou; com a versao, aparelho por aparelho
  ts-native update percent <versao> <n>  para quantos aparelhos em cada 100
  ts-native update pause|resume <versao>
  ts-native update cancel <versao> --send   ninguem mais instala, e quem usa volta para a anterior. Nao se desfaz
A chave: --key=<arquivo> ou TS_NATIVE_UPDATES_KEY. A senha do servidor: TS_NATIVE_UPDATES_TOKEN.`;

/** De quantas versoes anteriores se faz a diferenca; quem esta mais atras baixa inteiro. */
const BASES = 3;
/** Uma diferenca que nao poupa isto nao compensa o trabalho do aparelho. */
const WORTH = 0.8;

class Server {
  constructor(private readonly url: string, private readonly token: string) {}
  async ask(method: string, path: string, body?: Uint8Array | string): Promise<Response> {
    const answer = await fetch(`${this.url}/${path}`, { method, headers: { authorization: `Bearer ${this.token}` }, ...(body === undefined ? {} : { body }) });
    if (!answer.ok && method !== "HEAD") throw new Error(`o servidor respondeu ${answer.status}: ${(await answer.text()).slice(0, 300)}`);
    return answer;
  }
  async read<T>(path: string): Promise<T> { return await (await this.ask("GET", path)).json() as T; }
  async has(path: string): Promise<boolean> {
    const { status } = await this.ask("HEAD", path);
    if (status !== 200 && status !== 404) throw new Error(`o servidor respondeu ${status}`);
    return status === 200;
  }
  post(path: string, body: object): Promise<Response> { return this.ask("POST", path, JSON.stringify(body)); }
}

export async function update(args: ParsedArgs): Promise<number> {
  const [what, name] = args.positional;
  if (what === undefined) { console.log(USAGE); return 0; }
  if (what === "keys") return makeKeys(name);
  const { root, manifest } = loadProject(), { updates } = manifest;
  if (updates === undefined) throw new Error('falta "updates": { "url": "...", "channel": "..." } no ts-native.json');
  const token = process.env.TS_NATIVE_UPDATES_TOKEN ?? "";
  if (token === "") throw new Error("falta TS_NATIVE_UPDATES_TOKEN, a senha do servidor das versoes");
  const server = new Server(updates.url, token);
  if (what === "publish") {
    const system = flagString(args, "platform") ?? "windows";
    if (system !== "windows" && system !== "android") throw new Error("--platform e windows ou android");
    return publish(server, args, updates, system, join(root, "dist", system, folderName(manifest.title ?? manifest.name)));
  }
  const releases = await server.read<Summary[]>("releases");
  if (what === "status" && name === undefined) { printAll(releases); return 0; }
  const { release } = found(releases, name, what);
  if (what === "status") printOne(await server.read<Detail>(`releases/${release.id}`));
  else if (what === "pause" || what === "resume") {
    await server.post(what, { release: release.id });
    console.log(`${title(release)}: ${what === "pause" ? "pausada, ninguem mais recebe" : "volta a ser oferecida"}`);
  } else if (what === "percent") {
    const percent = percentOf(args.positional[2]);
    await server.post("percent", { release: release.id, percent });
    console.log(`${title(release)}: para ${percent} em cada 100 aparelhos`);
  } else if (what === "cancel") {
    if (!flagBoolean(args, "send")) {
      console.log(`cancelar ${title(release)}: ninguem mais instala, e quem usa volta para a anterior. Nao se desfaz. Para cancelar, repita com --send`);
      return 0;
    }
    await server.post("cancel", { signed: sign({ kind: "cancel", release: release.id, channel: release.channel, platform: release.platform }, privateKey(args)) });
    console.log(`${title(release)}: cancelada`);
  } else throw new Error(`update: "${what}" nao existe\n${USAGE}`);
  return 0;
}

const folderName = (name: string): string => name.replace(/[^\w.-]+/g, "-");
const title = ({ version, id }: Release): string => `${version} (${id})`;
const megabytes = (bytes: number): string => (bytes / 1e6).toFixed(2) + " MB";

function percentOf(given: string | undefined): number {
  const percent = Number(given);
  if (given === undefined || !(percent >= 0 && percent <= 100)) throw new Error("a porcentagem vai de 0 a 100");
  return percent;
}

function makeKeys(path: string | undefined): number {
  if (path === undefined) throw new Error("update keys: diga o arquivo, fora do repositorio");
  const file = resolve(path);
  if (existsSync(file) || existsSync(file + ".pub")) throw new Error(`${file} ja existe: outra chave no lugar dela deixaria os apps instalados sem atualizacao`);
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 3072, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  writeFileSync(file, privateKey, { mode: 0o600 });
  writeFileSync(file + ".pub", publicKey);
  console.log(`${file}: so de quem publica. Sem ela nao ha como atualizar os apps que ja estao instalados: guarde uma copia.\n${file}.pub: vai no app e no servidor.`);
  return 0;
}

function privateKey(args: ParsedArgs): string {
  const path = flagString(args, "key") ?? process.env.TS_NATIVE_UPDATES_KEY;
  if (path === undefined) throw new Error("falta a chave que assina: --key=<arquivo> ou TS_NATIVE_UPDATES_KEY");
  const key = readFileSync(resolve(path), "utf8");
  createPrivateKey(key);
  return key;
}
function sign(order: Order, key: string): Signed {
  const text = JSON.stringify(order);
  return { text, signature: createSign("RSA-SHA256").update(text).sign(key, "base64") };
}

/** Uma versao pelo nome dela ou pelo numero, quando so uma tem aquele numero. */
export function found(releases: readonly Summary[], name: string | undefined, what: string): Summary {
  if (name === undefined) throw new Error(`update ${what}: diga a versao ("ts-native update status" lista)`);
  const all = releases.filter(({ release }) => release.id === name || release.version === name), [first] = all;
  if (first === undefined) throw new Error(`nenhuma versao "${name}" no servidor`);
  if (all.length > 1) throw new Error(`${all.length} versoes com o numero ${name}: diga qual, por ${all.map(({ release }) => release.id).join(", ")}`);
  return first;
}

async function publish(server: Server, args: ParsedArgs, updates: UpdateSettings, system: string, folder: string): Promise<number> {
  const app = join(folder, "app");
  if (!existsSync(join(app, "version.json"))) throw new Error(`${folder} nao tem uma versao: rode "ts-native build --platform ${system} -O2" com "updates" no ts-native.json`);
  const { number, version } = JSON.parse(readFileSync(join(app, "version.json"), "utf8")) as Shipped, files = filesOf(app);
  if (JSON.stringify(files) !== readFileSync(join(app, "files.json"), "utf8")) throw new Error(`${app} mudou depois do build: faca outro`);
  const percent = percentOf(flagString(args, "percent") ?? "100"), [devices = 20, share = 0.1] = (flagString(args, "brake") ?? "20:0.1").split(":").map(Number);
  if (!(devices > 0 && share > 0 && share <= 1)) throw new Error("--brake e como 20:0.1");
  const windows = platformOf("win32", "x64"), fit = join(folder, FIT), key = privateKey(args), send = flagBoolean(args, "send");
  const { platform, compatibility } = existsSync(fit) ? JSON.parse(readFileSync(fit, "utf8")) as Fit : { platform: windows, compatibility: compatibilityOf(windows) };
  const release: Release = {
    id: version.release, version: number, channel: updates.channel, platform, sequence: version.sequence, compatibility, reversible: !flagBoolean(args, "no-return"),
  };
  const releases = await server.read<Summary[]>("releases");
  if (releases.some((one) => one.release.id === release.id)) throw new Error(`${title(release)} ja esta no servidor`);
  console.log(`${title(release)}, canal ${release.channel}, ${platform}, para ${percent} em cada 100 aparelhos; pausa sozinha com ${devices} aparelhos e mais de ${share * 100}% de falhas`);
  if (!release.reversible) console.log("sem volta: a anterior nao le o que esta grava, e cancelar so impede novas instalacoes");

  const differences = await makeDifferences(server, releases, release, files, app, flagString(args, "from"));
  const total = files.reduce((sum, file) => sum + file.size, 0);
  console.log(`inteira: ${files.length} arquivos, ${megabytes(total)}`);
  if (!send) { console.log("nada foi enviado. Para publicar, repita com --send"); return 0; }

  for (const file of files) if (!await server.has(`files/${file.sha256}`)) await server.ask("PUT", `files/${file.sha256}`, readFileSync(join(app, file.path)));
  for (const { name, bytes } of differences) await server.ask("PUT", `differences/${name}`, bytes);
  await server.post("publish", { signed: sign({ kind: "publish", release, files }, key), percent, brake: { devices, share } });
  console.log(`publicada. Acompanhe com "ts-native update status ${number}"`);
  return 0;
}

interface Difference { name: string; bytes: Uint8Array }

/** Do que cada aparelho ja tem para o que muda: das ultimas publicadas e, com `--from`, de um instalador que nao foi publicado. */
async function makeDifferences(
  server: Server, releases: readonly Summary[], release: Release, files: readonly VersionFile[], app: string, installer: string | undefined,
): Promise<Difference[]> {
  const bases: { title: string; files: readonly VersionFile[]; read: (file: VersionFile) => Promise<Uint8Array> }[] = [];
  const before = releases.filter((one) => one.release.channel === release.channel && one.release.platform === release.platform && one.state !== "canceled" && one.release.sequence < release.sequence)
    .sort((a, b) => b.release.sequence - a.release.sequence).slice(0, BASES);
  for (const one of before) {
    const detail = await server.read<Detail>(`releases/${one.release.id}`);
    bases.push({ title: title(one.release), files: detail.files, read: async (file) => (await server.ask("GET", `files/${file.sha256}`)).bytes() });
  }
  if (installer !== undefined) {
    const folder = join(resolve(installer), "app");
    bases.push({ title: `instalador em ${installer}`, files: filesOf(folder), read: async (file) => readFileSync(join(folder, file.path)) });
  }
  const made: Difference[] = [];
  for (const base of bases) {
    let bytes = 0;
    for (const file of files) {
      const old = base.files.find((one) => one.path === file.path);
      if (base.files.some((one) => one.sha256 === file.sha256)) continue;
      if (old === undefined) { bytes += file.size; continue; }
      const name = `${old.sha256}-${file.sha256}`, done = made.find((one) => one.name === name);
      const from = done === undefined ? await base.read(old) : undefined;
      if (from !== undefined && sha256(from) !== old.sha256) throw new Error(`o que o servidor tem de ${file.path} em ${base.title} nao e o que foi publicado`);
      const difference = done?.bytes ?? (from === undefined ? undefined : makeDelta(from, readFileSync(join(app, file.path)), (part) => deflateRawSync(part, { level: 9 })));
      const worth = difference !== undefined && difference.length < file.size * WORTH;
      if (worth && done === undefined) made.push({ name, bytes: difference });
      bytes += worth ? difference.length : file.size;
    }
    console.log(`de ${base.title}: ${megabytes(bytes)}`);
  }
  return made;
}

const STATE = { live: "no ar", paused: "pausada", braked: "PAUSOU SOZINHA", canceled: "cancelada" };
const REASON: Record<string, string> = {
  "crashed-opening": "caiu ao abrir", "never-drew": "abriu e nao mostrou nada", "crashed-after": "caiu varias vezes depois de aceita", canceled: "cancelada", missing: "o programa sumiu do disco",
};
const reasons = (list: readonly Count[]): string => list.map(({ name, devices }) => `${REASON[name] ?? name} ${devices}`).join(", ");

function table(rows: readonly (readonly (string | number)[])[]): void {
  const widths = (rows[0] ?? []).map((_, at) => Math.max(...rows.map((row) => String(row[at]).length)));
  for (const row of rows) console.log(row.map((cell, at) => typeof cell === "number" ? String(cell).padStart(widths[at] ?? 0) : cell.padEnd(widths[at] ?? 0)).join("  ").trimEnd());
}

export function printAll(releases: readonly Summary[]): void {
  if (releases.length === 0) { console.log("nenhuma versao publicada"); return; }
  table([
    ["versao", "sistema", "canal", "situacao", "%", "oferecida", "baixou", "instalou", "confirmou", "falhou", "voltou", "sem resposta", "usam"],
    ...[...releases].sort((a, b) => b.release.sequence - a.release.sequence).map((one) => [
      one.release.version, one.release.platform, one.release.channel, STATE[one.state], one.percent, one.offered, one.downloaded, one.opened, one.confirmed, one.failed, one.undone, one.silent, one.using,
    ]),
  ]);
}

export function printOne({ summary, devices }: Pick<Detail, "summary" | "devices">): void {
  const { release, health } = summary, each = (count: number): string => health.opens === 0 ? "-" : (count / health.opens).toFixed(2);
  console.log(`${title(release)}, publicada com o numero de ordem ${release.sequence}`);
  printAll([summary]);
  if (summary.failures.length > 0) console.log("falhas: " + reasons(summary.failures));
  if (summary.undoings.length > 0) console.log("voltas: " + reasons(summary.undoings));
  console.log(`saude: ${health.opens} aberturas; por abertura, ${each(health.crashes)} quedas, ${each(health.errors)} erros, ${each(health.stalls)} travadas; abre em ate ${health.openMs} ms; ate ${health.memory} MB`);
  if (devices.length === 0) return;
  table([
    ["aparelho", "nome", "agora", "desde", "baixou", "motivo"],
    ...devices.map((one) => [
      one.device.slice(0, 12), one.label === "" ? "-" : one.label, one.now, new Date(one.since).toISOString().slice(0, 16).replace("T", " "),
      one.downloaded === 0 ? "-" : `${megabytes(one.bytes)}${one.whole ? " inteira" : ""}`,
      one.undoneBy !== "" ? `${REASON[one.undoneBy] ?? one.undoneBy}${one.code === 0 ? "" : ` (codigo ${one.code > 0x7fffffff ? "0x" + one.code.toString(16) : one.code})`}` : one.failedAt === "" ? "-" : one.failedAt,
    ]),
  ]);
}
