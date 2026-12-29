// The signal of the updates in an app that a launcher opened, against the server: a new version comes by itself, is ready, and `reload` asks the launcher.
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Launched } from "@meedwire/native-updates/launch";
import { type Order, sign, type VersionFile } from "@meedwire/native-updates/orders";
import { compatibilityOf, platformOf } from "@meedwire/native-updates/platform";
import type { Detail } from "@meedwire/native-updates/serve";
import { UpdateStore } from "@meedwire/native-updates/serve";
import { workEnds, workStarts } from "@meedwire/ts-native-ui/work";

const root = mkdtempSync(join(tmpdir(), "ui-updates-")), installed = join(root, "installed"), TOKEN = "a-token-only-for-this-test";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const platform = platformOf(process.platform, process.arch), said: string[] = [];
const launchedNow: Launched = {
  folder: join(root, "updates"), installed, shipped: { id: "a.b", program: "app", number: "1.0.0", version: { release: "installer", sequence: 0, folder: "", reversible: true } },
  well: () => { said.push("well"); }, again: () => { said.push("again"); return true; },
};
void mock.module("@meedwire/native-updates/launched", () => ({ launched: () => launchedNow }));
void mock.module("@meedwire/native-app", () => ({ quitApp: () => { said.push("quit"); } }));
let ending: () => void = () => {};
void mock.module("@meedwire/native-app/storage", () => ({ atEnd: (run: () => void) => { ending = run; } }));
const { updates } = await import("./index.ts");

let http: Server, url = "";
const until = async (what: () => boolean): Promise<void> => { for (const end = Date.now() + 15_000; !what();) { if (Date.now() > end) throw new Error("it did not happen: " + JSON.stringify(updates.state.get())); await Bun.sleep(10); } };
const call = (method: string, path: string, body?: BodyInit): Promise<Response> => fetch(url + path, { method, body: body ?? null, headers: { authorization: "Bearer " + TOKEN } });

beforeAll(async () => {
  mkdirSync(installed);
  writeFileSync(join(installed, "app"), "one");
  const store = new UpdateStore({ folder: join(root, "server"), publicKey, token: TOKEN });
  http = createServer((request, response) => { if (!store.handle(request, response)) response.writeHead(418).end(); });
  await new Promise<void>((done) => { http.listen(0, "127.0.0.1", done); });
  const address = http.address();
  url = "http://127.0.0.1:" + (typeof address === "object" && address !== null ? address.port : 0) + "/updates";
  const bytes = new TextEncoder().encode("two"), files: VersionFile[] = [{ path: "app", sha256: createHash("sha256").update(bytes).digest("hex"), size: 3 }];
  const order: Order = { kind: "publish", files, release: { id: "r2", version: "1.0.1", channel: "test", platform, sequence: 2, compatibility: compatibilityOf(platform), reversible: true } };
  await call("PUT", "/files/" + files[0]?.sha256, bytes);
  expect((await call("POST", "/publish", JSON.stringify({ signed: sign(order, privateKey), percent: 100, brake: { devices: 100, share: 1 } }))).status).toBe(200);
});
afterAll(() => { http.close(); rmSync(root, { recursive: true, force: true }); });

test("without a start there are no updates", async () => {
  expect(updates.state.get().enabled).toBe(false);
  expect(await updates.check()).toBe(false);
  expect(updates.reload()).toBe(false);
});

test("nothing happens before the first frame; after it the version is well, the next one comes and is ready, and the server knows how the app goes", async () => {
  updates.start({ url, publicKey, channel: "test", label: "shop" });
  expect(updates.state.get()).toMatchObject({ enabled: true, running: "installer", ready: false });
  await Bun.sleep(200);
  expect(said).toEqual([]);
  workStarts();
  workEnds(true);
  await until(() => updates.state.get().ready);
  expect(said).toEqual(["well"]);
  expect(updates.state.get()).toMatchObject({ available: "1.0.1", checking: false, progress: null, error: "" });
  const { devices } = await (await call("GET", "/releases/r2")).json() as Detail;
  expect(devices.map(({ label, now }) => [label, now])).toEqual([["shop", "ready"]]);
  expect(updates.reload()).toBe(true);
  expect(said).toEqual(["well", "again", "quit"]);
});

test("the server away: the reason is in the state, and the version that is ready stays", async () => {
  http.closeAllConnections();
  await new Promise((done) => { http.close(done); });
  expect(await updates.check()).toBe(false);
  expect(updates.state.get().error).not.toBe("");
  expect(updates.state.get().ready).toBe(true);
  ending();
}, 60_000);
