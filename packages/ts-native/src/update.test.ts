// O comando inteiro contra o servidor de verdade, em outro processo: o que `ts-native update` manda, mostra e se recusa a mandar.
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Shipped } from "@meedwire/native-updates/launch";
import { parseArgs } from "./args.ts";
import { filesOf, unpackVersion } from "./update-build.ts";
import { update } from "./update.ts";

const root = mkdtempSync(join(tmpdir(), "ts-native-update-")), project = join(root, "app"), key = join(root, "key"), TOKEN = "a-token-only-for-this-test";
const here = process.cwd(), repository = resolve(import.meta.dir, "../../..");
let server: Bun.Subprocess<"ignore", "pipe", "inherit">;

/** O que o comando escreve na tela. */
async function run(line: string): Promise<string> {
  const lines: string[] = [], log = spyOn(console, "log").mockImplementation((text: string) => { lines.push(text); });
  try { expect(await update(parseArgs(line.split(" ")))).toBe(0); } finally { log.mockRestore(); }
  return lines.join("\n");
}
/** O que o build deixa em `dist`. */
function build(number: string, sequence: number, change: string, folder = join(project, "dist/windows/Loja")): void {
  const app = join(folder, "app"), program = new Uint8Array(200_000).map((_, at) => (at * 7919) >>> 5);
  program.set(new TextEncoder().encode(change), 90_000);
  mkdirSync(join(app, "resources"), { recursive: true });
  writeFileSync(join(app, "Loja.exe"), program);
  writeFileSync(join(app, "resources/app.txt"), "Loja");
  const shipped: Shipped = { id: "a.b", program: "Loja.exe", number, version: { release: "r" + sequence, sequence, folder: "", reversible: true } };
  writeFileSync(join(app, "version.json"), JSON.stringify(shipped));
  writeFileSync(join(app, "files.json"), JSON.stringify(filesOf(app)));
}

beforeAll(async () => {
  await run(`keys ${key}`);
  writeFileSync(join(root, "server.ts"), `
    import { createServer } from "node:http";
    import { readFileSync } from "node:fs";
    import { UpdateStore } from "${repository}/packages/native-updates/src/serve.ts";
    const store = new UpdateStore({ folder: "${root}/server", publicKey: readFileSync("${key}.pub", "utf8"), token: "${TOKEN}" });
    const http = createServer((request, response) => { if (!store.handle(request, response)) response.writeHead(418).end(); });
    http.listen(0, "127.0.0.1", () => { console.log(http.address().port); });`);
  server = Bun.spawn(["bun", "--preload", "./scripts/dev/bun-engine-preload.ts", join(root, "server.ts")], { cwd: repository, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  const { value } = await server.stdout.getReader().read();
  mkdirSync(project);
  writeFileSync(join(project, "ts-native.json"), JSON.stringify({
    name: "Loja", template: "app", entry: "ui.tsx", platforms: ["windows"], updates: { url: `http://127.0.0.1:${new TextDecoder().decode(value).trim()}/updates/`, channel: "test" },
  }));
  process.env.TS_NATIVE_UPDATES_TOKEN = TOKEN;
  process.env.TS_NATIVE_UPDATES_KEY = key;
  process.chdir(project);
});
afterAll(() => { process.chdir(here); server.kill(); rmSync(root, { recursive: true, force: true }); });

test("a chave que assina so a pessoa le, e outra nao toma o lugar dela", async () => {
  expect(statSync(key).mode & 0o777).toBe(0o600);
  expect(readFileSync(key + ".pub", "utf8")).toStartWith("-----BEGIN PUBLIC KEY-----");
  await expect(update(parseArgs(["keys", key]))).rejects.toThrow("ja existe");
});
test("publish mostra o que iria e so envia com --send", async () => {
  build("1.0.0", 1, "um");
  expect(await run("publish")).toContain("nada foi enviado");
  expect(await run("status")).toBe("nenhuma versao publicada");
  expect(await run("publish --percent=5 --send")).toContain("1.0.0 (r1), canal test, win32-x64, para 5 em cada 100 aparelhos; pausa sozinha com 20 aparelhos e mais de 10% de falhas");
  await expect(update(parseArgs(["publish"]))).rejects.toThrow("ja esta no servidor");
});
test("a versao seguinte vai em pedaco: da anterior que o servidor tem e do instalador que nunca foi publicado", async () => {
  const installer = join(root, "installer");
  build("0.9.0", 0, "zero", installer);
  build("1.0.1", 2, "dois");
  const shown = await run(`publish --from=${installer} --send`);
  expect(shown).toContain("de 1.0.0 (r1): 0.00 MB");
  expect(shown).toContain(`de instalador em ${installer}: 0.00 MB`);
  expect(shown).toContain("inteira: 2 arquivos, 0.20 MB");
});
test("o que mudou depois do build nao e publicado", async () => {
  build("1.0.2", 3, "tres");
  writeFileSync(join(project, "dist/windows/Loja/app/resources/app.txt"), "outra");
  await expect(update(parseArgs(["publish", "--send"]))).rejects.toThrow("mudou depois do build");
});
test("porcentagem, pausa, retomada e cancelamento, pelo numero da versao", async () => {
  await run("percent 1.0.0 25");
  await run("pause 1.0.0");
  expect(await run("status")).toMatch(/1\.0\.0 +win32-x64 +test +pausada +25 /);
  await run("resume 1.0.0");
  expect(await run("cancel 1.0.1")).toContain("repita com --send");
  expect(await run("status")).toMatch(/1\.0\.1 +win32-x64 +test +no ar .*\n1\.0\.0 +win32-x64 +test +no ar /);
  await run("cancel 1.0.1 --send");
  expect(await run("status 1.0.1")).toContain("cancelada");
  await expect(update(parseArgs(["pause", "9.9.9"]))).rejects.toThrow('nenhuma versao "9.9.9"');
});
test("a versao do Android sai do APK, e serve para quem tem o mesmo lado Java", async () => {
  const inside = join(root, "apk"), apk = join(root, "app.apk"), folder = join(project, "dist/android/Loja");
  const put = (path: string, text: string): void => { mkdirSync(join(inside, path, ".."), { recursive: true }); writeFileSync(join(inside, path), text); };
  put("lib/arm64-v8a/libversion.so", "o programa ".repeat(900));
  put("lib/arm64-v8a/libapp.so", "o lancador");
  put("assets/assets/notas.txt", "texto ".repeat(900));
  put("assets/ts-native-host.txt", "camera");
  put("classes.dex", "java");
  execFileSync("zip", ["-q", "-r", "-n", ".so", apk, "."], { cwd: inside });
  unpackVersion(apk, folder, { id: "a.b", program: "", number: "2.0.0", version: { release: "android2", sequence: 9, folder: "", reversible: true } });
  expect(filesOf(join(folder, "app")).map(({ path, size }) => [path, size])).toEqual([["assets/notas.txt", 5400], ["libversion.so", 9900]]);
  expect(JSON.parse(readFileSync(join(folder, "fit.json"), "utf8"))).toEqual({ platform: "android-arm64", compatibility: expect.stringMatching(/^android-arm64-1-[0-9a-f]+$/) });
  expect(await run("publish --platform=android --send")).toContain("canal test, android-arm64, para 100");
  expect(await run("status")).toMatch(/2\.0\.0 +android-arm64 +test +no ar/);
});
