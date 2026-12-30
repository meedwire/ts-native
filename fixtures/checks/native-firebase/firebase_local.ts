// native-firebase from the first call to the last, against servers this program opens on its own machine: the login, who may write,
// the listeners of the Realtime Database, a transaction, a query, and what the servers refuse. No emulator and no network.
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { createHash } from "native:crypto";
import { Date } from "native:date";
import http from "native:http";
import { JSON } from "native:json";
import type { Socket } from "native:net";
import { process } from "native:process";
import "native:string";
import { FirebaseError, getApps, initializeApp } from "@meedwire/native-firebase/app";
import { connectAuthEmulator, getAuth, onAuthStateChanged, signInWithCustomToken, signInWithEmailAndPassword, signOut } from "@meedwire/native-firebase/auth";
import { child, get, getDatabase, goOffline, limitToLast, onChildAdded, onChildChanged, onChildRemoved, onValue, orderByChild, push, query, ref, remove, runTransaction, set, update } from "@meedwire/native-firebase/database";

interface Order { total: number; table: string }
/** What the package sends, whole: the typed JSON refuses a field that the type does not have. */
interface Body { p?: string; cred?: string; d?: Order | null; h?: string; t?: number; q?: { i?: string; l?: number; vf?: string } }
interface Message { t: string; d: { r?: number; a?: string; b?: Body } }
interface Login { email?: string; password?: string; token?: string; idToken?: string; returnSecureToken?: boolean }

const NAMES = ["a", "b", "c"];
const orders: (Order | null)[] = [{ total: 30, table: "m1" }, { total: 10, table: "m2" }, { total: 20, table: "m3" }];

/** The server of the login: one account, and the token that a server of the shop would sign. */
function login(url: string, body: string): { status: number; text: string } {
  const asked = JSON.parse<Login>(body), tokens = '"idToken":"token-1","refreshToken":"again","expiresIn":"3600"';
  if (url.includes("signInWithPassword")) {
    if (asked.password !== "segredo") return { status: 400, text: '{"error":{"code":400,"message":"INVALID_LOGIN_CREDENTIALS"}}' };
    return { status: 200, text: `{"localId":"ana","email":"${asked.email ?? ""}","displayName":"Ana Ação",${tokens}}` };
  }
  if (url.includes("signInWithCustomToken")) return { status: 200, text: `{${tokens}}` };
  if (url.includes("lookup")) return { status: 200, text: '{"users":[{"localId":"aparelho-7"}]}' };
  return { status: 404, text: "{}" };
}

/** A frame of a server: never masked. */
function frame(text: string): Buffer {
  const payload = Buffer.from(text), size = payload.length;
  return Buffer.concat([Buffer.from(size < 126 ? [0x81, size] : [0x81, 126, size >> 8, size & 255]), payload]);
}

/** The server of the database: the folder `orders`, only for who is in; nothing else may be touched. */
function answer(message: Message, state: { inside: boolean; listening: boolean }): string[] {
  const { r, a, b } = message.d, path = b?.p ?? "", out: string[] = [];
  const folder = (): string => `{${NAMES.map((name, index) => `"${name}":${JSON.stringify(orders[index] ?? null)}`).join(",")}}`;
  const reply = (body: string): void => { out.push(`{"t":"d","d":{"r":${r ?? 0},"b":${body}}}`); };
  if (a === "auth") {
    state.inside = b?.cred === "token-1";
    reply(state.inside ? '{"s":"ok","d":{}}' : '{"s":"invalid_token","d":""}');
  } else if (a === "unauth") {
    state.inside = false;
    reply('{"s":"ok","d":""}');
  } else if (!state.inside || !path.startsWith("/orders")) {
    reply('{"s":"permission_denied","d":"Permission denied"}');
  } else if (a === "q") {
    state.listening = true;
    out.push(`{"t":"d","d":{"a":"d","b":{"p":"orders","d":${folder()}}}}`);
    reply('{"s":"ok","d":{}}');
  } else if (a === "g") {
    const index = NAMES.indexOf(path.slice(8));
    reply(`{"s":"ok","d":${index < 0 ? folder() : JSON.stringify(orders[index] ?? null)}}`);
  } else if (a === "p") {
    const index = NAMES.indexOf(path.slice(8)), given = b?.d ?? null;
    if (index >= 0) orders[index] = given;
    if (state.listening) out.push(`{"t":"d","d":{"a":"d","b":{"p":"${path.slice(1)}","d":${JSON.stringify(given)}}}}`);
    reply('{"s":"ok","d":""}');
  } else reply('{"s":"ok","d":""}');
  return out;
}

const server = http.createServer((request, response) => {
  const parts: Buffer[] = [];
  request.on("data", (chunk: Buffer) => { parts.push(chunk); });
  request.on("end", () => {
    const { status, text } = login(request.url ?? "", Buffer.concat(parts).toString());
    response.writeHead(status, { "content-type": "application/json" }).end(text);
  });
});
server.on("upgrade", (request: http.IncomingMessage, socket: Socket, head: Buffer) => {
  const state = { inside: false, listening: false }, key = request.headers["sec-websocket-key"] ?? "";
  let input = Buffer.concat([head]);
  const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.write(frame(`{"t":"c","d":{"t":"h","d":{"ts":${Date.now()},"v":"5","h":"127.0.0.1:${port}","s":"s1"}}}`));
  socket.on("error", () => {});
  socket.on("data", (chunk: Buffer) => {
    input = Buffer.concat([input, chunk]);
    while (input.length >= 6) {
      const short = (input[1] ?? 0) & 127, at = short === 126 ? 4 : 2, size = short === 126 ? input.readUInt16BE(2) : short;
      if (input.length < at + 4 + size) return;
      const payload = Buffer.alloc(size), kind = (input[0] ?? 0) & 15;
      for (let index = 0; index < size; index += 1) payload[index] = (input[at + 4 + index] ?? 0) ^ (input[at + (index & 3)] ?? 0);
      input = input.subarray(at + 4 + size);
      if (kind === 8) { socket.end(); return; }
      if (kind !== 1) continue;
      const message = JSON.parse<Message>(payload.toString());
      if (message.t === "d") for (const text of answer(message, state)) socket.write(frame(text));
    }
  });
});
let port = 0;

const why = (error: unknown): string => (error instanceof FirebaseError ? error.code : String(error));
const failing = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
    return "accepted";
  } catch (error) {
    return why(error);
  }
};

async function main(): Promise<void> {
  const app = initializeApp({ projectId: "demo-pacote", apiKey: "falsa", databaseURL: `http://127.0.0.1:${port}?ns=demo-pacote` });
  const auth = getAuth(app), database = getDatabase(app), all = ref(database, "orders");
  connectAuthEmulator(auth, `http://127.0.0.1:${port}`);
  console.log("app", app.name, getApps().length, initializeApp(app.options) === app);
  onAuthStateChanged(auth, (user) => { console.log("who", user === null ? "nobody" : `${user.uid} ${user.displayName ?? "-"}`); });
  await auth.authStateReady();
  console.log("nobody in", await failing(get(all)), await failing(set(child(all, "a"), null)));
  console.log("wrong password", await failing(signInWithEmailAndPassword(auth, "ana@exemplo.com", "outra")));
  const { user } = await signInWithEmailAndPassword(auth, "ana@exemplo.com", "segredo");
  console.log("in", user.email ?? "-", await user.getIdToken());

  const events: string[] = [];
  const stop = [
    onChildAdded(all, (one) => { events.push(`+${one.key ?? ""}`); }),
    onChildChanged(all, (one) => { events.push(`~${one.key ?? ""}`); }),
    onChildRemoved(all, (one) => { events.push(`-${one.key ?? ""}`); }),
  ];
  const first = await new Promise<string>((resolve) => { onValue(all, (folder) => { resolve(`${folder.size} ${folder.child("a/table").exists() ? "with" : "without"} table`); }, { onlyOnce: true }); });
  console.log("folder", first);
  await update(child(all, "b"), {});
  await set(child(all, "b"), { total: 50, table: "m2" });
  const { committed, snapshot } = await runTransaction(child(all, "c"), (now) => (typeof now === "object" && now !== null ? { ...now, total: 21 } : now));
  console.log("transaction", committed, JSON.stringify(snapshot.val()));
  await remove(child(all, "a"));
  console.log("events", events.join(" "));
  const best: string[] = [];
  (await get(query(all, orderByChild("total"), limitToLast(1)))).forEach((one) => { best.push(`${one.key ?? ""} ${JSON.stringify(one.val())}`); });
  console.log("most", best.join());
  console.log("key", push(all).key?.length ?? 0, "of others", await failing(set(ref(database, "users/x"), { total: 1, table: "m1" })));
  for (const one of stop) one();

  await signOut(auth);
  console.log("out", await failing(get(all)));
  const device = await signInWithCustomToken(auth, "signed by the shop");
  console.log("device", device.user.uid, (await get(child(all, "b/total"))).exists());
  goOffline(database);
}

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  port = address !== null && typeof address === "object" ? address.port : 0;
  main().then(() => {
    console.log("FIREBASE_LOCAL_DONE");
    process.exit(0);
  }, (error) => {
    console.log("stopped", why(error));
    process.exit(1);
  });
});
