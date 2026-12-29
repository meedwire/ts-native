// The same story over HTTP and in real folders.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash, generateKeyPairSync } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { reason, type Settings, Updates } from "./client.ts";
import { makeDelta } from "./delta-make.ts";
import { type Installed, opening } from "./device.ts";
import { folderDisk, savedState, saveState } from "./disk.ts";
import { httpNetwork } from "./network.ts";
import { type Order, sign, type VersionFile } from "./orders.ts";
import { UpdateStore } from "./serve.ts";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const TOKEN = "a-token-only-for-this-test", INSTALLER: Installed = { release: "installer", sequence: 0, folder: "", reversible: true };
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const program = (seed: number, change: string): Uint8Array => {
  const bytes = new Uint8Array(300_000);
  for (let at = 0, state = seed; at < bytes.length; at++) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; bytes[at] = state >>> 24; }
  bytes.set(Buffer.from(change), 150_000);
  return bytes;
};
type Files = Record<string, Uint8Array>;
const FIRST: Files = { "app.exe": program(1, "one"), "fonts/a.ttf": program(2, "letters") };

const root = mkdtempSync(join(tmpdir(), "native-updates-"));
let store: UpdateStore, http: Server, url = "";
/** Cuts the connection after so many bytes of a file; 0 does not cut. */
let cutAfter = 0, asked: string[] = [], known = (_: string): boolean => true;
const start = (): UpdateStore => new UpdateStore({ folder: join(root, "server"), publicKey, token: TOKEN, allow: (request, device) => known(request.headers["x-device"] === undefined ? "" : device) });

beforeAll(async () => {
  store = start();
  http = createServer((request, response) => {
    asked.push(request.method + " " + (request.url ?? "").slice(9, 16) + (request.headers.range ?? ""));
    if (cutAfter > 0 && request.url?.startsWith("/updates/files/") === true) {
      const write = response.write.bind(response);
      let sent = 0;
      response.write = ((bytes: Uint8Array) => {
        sent += bytes.length;
        if (sent < cutAfter) return write(bytes);
        cutAfter = 0;
        write(bytes.subarray(0, 1000), () => { response.destroy(); });
        return true;
      }) as typeof response.write;
    }
    if (!store.handle(request, response)) response.writeHead(418).end();
  });
  await new Promise<void>((done) => { http.listen(0, "127.0.0.1", done); });
  const address = http.address();
  url = "http://127.0.0.1:" + (typeof address === "object" && address !== null ? address.port : 0) + "/updates";
});
afterAll(() => { http.close(); rmSync(root, { recursive: true, force: true }); });

const call = (method: string, path: string, body?: BodyInit, token = TOKEN): Promise<Response> => fetch(url + path, { method, body: body ?? null, headers: { authorization: "Bearer " + token } });
const listOf = (files: Files): VersionFile[] => Object.entries(files).map(([path, bytes]) => ({ path, sha256: sha(bytes), size: bytes.length, ...(path.endsWith(".exe") ? { executable: true } : {}) }));
let sequence = 0;
async function publish(files: Files, before?: Files): Promise<string> {
  const id = "r" + ++sequence, order: Order = { kind: "publish", files: listOf(files), release: { id, version: "1." + sequence, channel: "c", platform: "p", sequence, compatibility: "w", reversible: true } };
  for (const bytes of Object.values(files)) expect((await call("PUT", "/files/" + sha(bytes), bytes)).status).toBe(200);
  for (const [path, bytes] of Object.entries(files)) {
    const old = before?.[path];
    if (old !== undefined && sha(old) !== sha(bytes)) expect((await call("PUT", "/differences/" + sha(old) + "-" + sha(bytes), makeDelta(old, bytes, (one) => deflateRawSync(one)))).status).toBe(200);
  }
  const answer = await call("POST", "/publish", JSON.stringify({ signed: sign(order, privateKey), percent: 100, brake: { devices: 100, share: 1 } }));
  expect([answer.status, await answer.text()]).toEqual([200, "{}"]);
  return id;
}
class Device {
  readonly folder: string;
  readonly installed: string;
  updates: Updates;
  constructor(name: string) {
    this.folder = join(root, name, "updates");
    this.installed = join(root, name, "installed");
    for (const [path, bytes] of Object.entries(FIRST)) { mkdirSync(dirname(join(this.installed, path)), { recursive: true }); writeFileSync(join(this.installed, path), bytes); }
    writeFileSync(join(this.installed, "files.json"), JSON.stringify(listOf(FIRST)));
    this.updates = this.open();
  }
  readonly progress: number[] = [];
  open(): Updates {
    const state = opening(savedState(this.folder, INSTALLER, Date.now()), INSTALLER);
    saveState(this.folder, state);
    const settings: Settings = { publicKey, channel: "c", platform: "p", compatibility: "w", label: "" };
    this.updates = new Updates(state, settings, folderDisk(this.folder, this.installed), httpNetwork({ url, folder: this.folder, headers: () => ({ "x-device": "me" }), silence: 3000 }), ({ progress }) => {
      if (progress !== null) this.progress.push(progress);
    });
    return this.updates;
  }
  running(): Files {
    const { folder } = this.updates.now.running, at = folder === "" ? this.installed : join(this.folder, folder);
    return Object.fromEntries(Object.keys(FIRST).map((path) => [path, Uint8Array.from(readFileSync(join(at, path)))]));
  }
  async update(): Promise<Files> { await this.updates.check(); await this.updates.fetch(); this.updates.close(); this.open(); return this.running(); }
}

describe("over HTTP and in real folders", () => {
  test("only the difference comes, the version opens with the published bytes, and the server knows", async () => {
    const next = { ...FIRST, "app.exe": program(1, "two") }, id = await publish(next, FIRST), device = new Device("good");
    asked = [];
    expect(await device.update()).toEqual(next);
    expect(asked).toEqual(["POST hello", "GET differe", "POST hello"]);
    device.updates.confirm();
    await device.updates.check();
    const { summary, devices } = await (await call("GET", "/releases/" + id)).json() as { summary: { confirmed: number }; devices: { bytes: number; whole: boolean }[] };
    expect([summary.confirmed, devices[0]?.whole, (devices[0]?.bytes ?? 9999) < 300]).toEqual([1, false, true]);
  });
  test("the progress follows what comes, and not only the files that ended", async () => {
    await publish({ ...FIRST, "app.exe": program(6, "whole") });
    const device = new Device("progress");
    await device.update();
    const { progress } = device;
    // The first of the two files is half of the version: there are steps inside it.
    expect(progress.filter((one) => one > 0 && one < 0.5).length).toBeGreaterThan(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect([progress.at(-1), progress.length < 110]).toEqual([1, true]);
  });
  test("the network falls in the middle: it goes on from there, in the same request to the app", async () => {
    const next = { ...FIRST, "app.exe": program(7, "x") };
    await publish(next);
    cutAfter = 100_000;
    asked = [];
    expect(await new Device("cut").update()).toEqual(next);
    const files = asked.filter((one) => one.startsWith("GET files"));
    expect(files.length).toBe(2);
    expect(Number(files[1]?.split("bytes=")[1]?.slice(0, -1))).toBeGreaterThan(1000);
  });
  test.each([[5000], [300_000], [400_000]])("%i wrong bytes left from another time are thrown away, and the file comes whole in the same request", async (left) => {
    const next = { ...FIRST, "app.exe": program(9, "y" + left) }, id = await publish(next), device = new Device("piece" + left);
    const piece = join(device.folder, id + "-" + sequence + ".part", "app.exe");
    mkdirSync(dirname(piece), { recursive: true });
    writeFileSync(piece, new Uint8Array(left).fill(7));
    expect(await device.update()).toEqual(next);
  });
  test("a file that changed on the disk after it came does not enter: the version comes again", async () => {
    const next = { ...FIRST, "app.exe": program(10, "z") }, id = await publish(next), device = new Device("changed");
    // The machine stopped with everything there, before the version took its name.
    const part = join(device.folder, id + "-" + sequence + ".part");
    for (const [path, bytes] of Object.entries(next)) { mkdirSync(dirname(join(part, path)), { recursive: true }); writeFileSync(join(part, path), path === "app.exe" ? bytes.with(200_000, 1).with(200_001, 2) : bytes); }
    expect(await device.update()).toEqual(next);
  });
  test("the server starts again with a line cut by the power, and knows the same", async () => {
    const before = await (await call("GET", "/releases")).text();
    store.close();
    appendFileSync(join(root, "server", "book"), '{"kind":"events","at":1,"dev');
    store = start();
    expect(await (await call("GET", "/releases")).text()).toBe(before);
    expect(readFileSync(join(root, "server", "book"), "utf8").endsWith("}\n")).toBe(true);
  });
  test("canceled: it goes back to the files of the installer", async () => {
    const id = await publish({ ...FIRST, "app.exe": program(8, "bad") }), device = new Device("back");
    await device.update();
    device.updates.confirm();
    await call("POST", "/cancel", JSON.stringify({ signed: sign({ kind: "cancel", release: id, channel: "c", platform: "p" }, privateKey) }));
    await device.updates.check();
    expect(device.updates.now.recalled).toBe(true);
    device.updates.close();
    device.open();
    expect(device.running()).toEqual(FIRST);
    await device.updates.tidy();
    expect(readdirSync(device.folder).sort()).toEqual(["device", "state"]);
  });
  test("a state that cannot be read: the same device, from the version of the installer", async () => {
    const device = new Device("lost"), number = readFileSync(join(device.folder, "device"), "utf8");
    writeFileSync(join(device.folder, "state"), "{");
    device.open();
    expect([device.updates.now.running.release, readFileSync(join(device.folder, "state"), "utf8").includes(number)]).toEqual(["installer", true]);
  });
});

test("what stopped a request is said, and not only that it failed", () => {
  expect(reason(new TypeError("fetch failed", { cause: new Error("the system refused it") }))).toBe("fetch failed: the system refused it");
  expect([reason(new Error("the server is silent")), reason("x")]).toEqual(["the server is silent", "x"]);
});

describe("who should not", () => {
  test("publishes, sends nor looks without the token; and a device does not speak for another", async () => {
    const bytes = Buffer.from("x");
    expect([
      (await call("PUT", "/files/" + sha(bytes), bytes, "wrong")).status, (await call("POST", "/pause", "{}", "wrong")).status, (await call("GET", "/releases", undefined, "")).status,
    ]).toEqual([404, 403, 404]);
    known = () => false;
    const device = new Device("stranger");
    await expect(device.updates.check()).rejects.toThrow("403");
    known = () => true;
  });
  test("leaves the folder, sends what the name does not say, or publishes what is not there", async () => {
    for (const path of ["/files/../book", "/files/..%2fbook", "/files/book", "/differences/a-b", "/files/" + "A".repeat(64)]) expect((await call("GET", path)).status).toBe(404);
    expect((await call("PUT", "/files/" + "0".repeat(64), "x")).status).toBe(400);
    expect(readdirSync(join(root, "server", "files")).filter((name) => name.endsWith(".part"))).toEqual([]);
    const order: Order = { kind: "publish", files: [{ path: "a", sha256: "0".repeat(64), size: 1 }], release: { id: "none", version: "", channel: "c", platform: "p", sequence: 99, compatibility: "w", reversible: true } };
    expect((await call("POST", "/publish", JSON.stringify({ signed: sign(order, privateKey), percent: 100, brake: { devices: 1, share: 1 } }))).status).toBe(409);
    expect((await call("POST", "/hello", "x".repeat(300_000))).status).toBe(413);
    expect((await fetch(url.replace("/updates", "/other"))).status).toBe(418);
    expect(existsSync(join(root, "server", "files", "0".repeat(64)))).toBe(false);
  });
});
