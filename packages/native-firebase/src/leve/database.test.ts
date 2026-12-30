// O Realtime Database quando a rede ou o servidor falham, contra um servidor de mentira nesta máquina.
import "../testing/native-modules.ts";
import { afterEach, expect, test } from "bun:test";
import type { Database } from "./database.ts";
const { FirebaseError, initializeApp } = await import("./app.ts");
const { connectDatabaseEmulator, get, getDatabase, goOffline, increment, limitToLast, onChildAdded, onChildChanged, onChildRemoved, onValue, orderByChild, query, ref, runTransaction, set, update } = await import("./database.ts");
const { FakeDatabase } = await import("../testing/fake-database.ts");
const { hurry, until } = await import("../testing/fast-clock.ts");
type Fake = InstanceType<typeof FakeDatabase>;

const LIMIT = 60_000, undo: (() => void)[] = [];
afterEach(() => { for (const one of undo.splice(0).reverse()) one(); });

function fake(): Fake {
  const server = new FakeDatabase();
  undo.push(() => { server.stop(); });
  return server;
}
let names = 0;
/** `direct`: pelo endereço, como o servidor de verdade; sem ele, como o emulador, que não muda de endereço. `asked`: há alguém dentro, e os pedidos de token ficam ali. */
function connect(server: Fake, { direct = false, asked }: { direct?: boolean; asked?: boolean[] } = {}): Database {
  const app = initializeApp({ projectId: "demo-pacote", apiKey: "falsa" }, "database" + ++names);
  if (asked !== undefined) app.credencial = { token: (fresh) => { asked.push(fresh); return Promise.resolve("token" + asked.length); } };
  const db = getDatabase(app, direct ? `http://127.0.0.1:${server.port}?ns=demo-x` : "https://demo-x.firebaseio.com");
  if (!direct) connectDatabaseEmulator(db, "127.0.0.1", server.port);
  undo.push(() => { goOffline(db); });
  return db;
}
const codeOf = (error: unknown): string => (error instanceof FirebaseError ? error.code : String(error));

test("sem resposta: gravar vai de novo; somar e transação falham com DISCONNECT, sem repetir", async () => {
  const server = fake(), db = connect(server), ended: string[] = [];
  await set(ref(db, "a"), 1);
  server.answer = () => null;
  const change = set(ref(db, "a"), 2).then(() => { ended.push("trocou"); });
  const sum = set(ref(db, "n"), increment(1)).then(() => { ended.push("somou"); }, (error) => { ended.push(codeOf(error)); });
  const transaction = runTransaction(ref(db, "t"), () => 1).then(() => { ended.push("transação"); }, (error) => { ended.push("transação " + codeOf(error)); });
  await until("os três pedidos", () => server.actions === "p,p,p,g");
  server.frames.length = 0;
  server.answer = (action) => (action === "g" ? { s: "ok", d: null } : action === "p" ? null : { s: "ok", d: "" });
  server.last.close();
  await until("a soma falhar", () => ended.length === 1);
  expect(ended).toEqual(["DISCONNECT"]);
  // A leitura da transação volta, e a gravação dela, já com resumo, sai pela primeira vez
  await until("o que se repete", () => server.actions === "p,g,p");
  expect(server.frames.map((frame) => frame.d.b["p"])).toEqual(["/a", "/t", "/t"]);
  server.frames.length = 0;
  server.answer = () => ({ s: "ok", d: "" });
  server.last.close();
  await Promise.all([change, sum, transaction]);
  expect(ended).toEqual(["DISCONNECT", "transação DISCONNECT", "trocou"]);
  expect(server.actions).toBe("p");
}, LIMIT);

test("a escuta volta com o resumo do que tem, e o app recebe só a diferença", async () => {
  const server = fake(), db = connect(server), seen: string[] = [], online: unknown[] = [];
  let data: Record<string, unknown> = { a: { n: 1 }, b: { n: 2 }, c: { n: 3 } };
  server.answer = (action, body) => { if (action === "q") server.send("d", { p: String(body["p"]).slice(1), d: data }); return { s: "ok", d: "" }; };
  onValue(ref(db, ".info/connected"), (snapshot) => { online.push(snapshot.val()); });
  onChildAdded(ref(db, "f"), (snapshot) => { seen.push("+" + snapshot.key); });
  onChildChanged(ref(db, "f"), (snapshot) => { seen.push("~" + snapshot.key); });
  onChildRemoved(ref(db, "f"), (snapshot) => { seen.push("-" + snapshot.key); });
  await until("a primeira foto", () => seen.length === 3);
  expect(server.frames[0]?.d.b["h"]).toBe("");
  seen.length = server.frames.length = 0;
  data = { a: { n: 1 }, b: { n: 20 }, d: { n: 4 } };
  server.last.close();
  await until("a diferença", () => seen.length === 3);
  expect(seen).toEqual(["-c", "+d", "~b"]);
  expect(server.frames[0]?.d.b["h"]).not.toBe("");
  expect(online).toEqual([false, true, false, true]);
}, LIMIT);

test("consulta: vai com a marca, e a resposta sem índice, que traz tudo, é filtrada aqui", async () => {
  const server = fake(), db = connect(server), seen: unknown[] = [];
  server.answer = (action) => { if (action === "q") server.send("d", { p: "f", d: { a: { n: 3 }, b: { n: 1 }, c: { n: 2 } } }); return { s: "ok", d: { w: ["no_index"] } }; };
  onValue(query(ref(db, "f"), orderByChild("n"), limitToLast(2)), (snapshot) => { snapshot.forEach((child) => { seen.push(child.key); }); });
  await until("a foto", () => seen.length > 0);
  expect(seen).toEqual(["c", "a"]);
  expect(server.frames[0]?.d.b["q"]).toEqual({ i: "n", l: 2, vf: "r" });
}, LIMIT);

test("ao abrir: quem é, o que escuta, o que grava; token vencido volta renovado; token trocado passa na frente", async () => {
  const server = fake(), asked: boolean[] = [], db = connect(server, { asked }), values: unknown[] = [];
  server.answer = (action) => { if (action === "q") server.send("d", { p: "a", d: 1 }); return { s: "ok", d: "" }; };
  onValue(ref(db, "a"), (snapshot) => { values.push(snapshot.val()); });
  await set(ref(db, "b"), 1);
  expect(server.actions).toBe("auth,q,p");
  expect(asked).toEqual([false]);
  server.frames.length = 0;
  server.send("ac", { s: "expired_token", d: "venceu" });
  await until("voltar com outro token", () => server.actions === "auth,q");
  expect(asked).toEqual([false, true]);
  expect(server.frames[0]?.d.b["cred"]).toBe("token2");
  expect(values).toEqual([1]);
  expect(server.urls.at(-1)).toContain("ls=sessao1");
  server.frames.length = 0;
  for (const tell of db.app.aoTrocarToken) tell();
  await get(ref(db, "z"));
  expect(server.actions).toBe("auth,g");
}, LIMIT);

test("token sempre recusado: três ou quatro tentativas em 9 s, depois espera", async () => {
  undo.push(hurry(10));
  const server = fake(), db = connect(server, { asked: [] });
  server.answer = (action) => ({ s: action === "auth" ? "invalid_token" : "ok", d: "" });
  onValue(ref(db, "a"), () => {});
  await until("a primeira", () => server.opened.length === 1);
  await Bun.sleep(900);
  expect(server.opened.length).toBeWithin(3, 6);
}, LIMIT);

test("o servidor manda ir para outro; quando o outro some, volta ao endereço do app", async () => {
  const first = fake(), second = fake(), db = connect(first, { direct: true }), ahead: unknown[] = [];
  first.hello = { v: "5", h: `127.0.0.1:${first.port}`, s: "s1" };
  second.hello = { v: "5", h: `127.0.0.1:${second.port}`, s: "s2" };
  await set(ref(db, "a"), 1);
  onValue(ref(db, ".info/serverTimeOffset"), (snapshot) => { ahead.push(snapshot.val()); });
  expect(Math.abs(Number(ahead[0]) - 5000)).toBeLessThan(2000);
  first.control("r", `127.0.0.1:${second.port}`);
  await until("ir para o outro", () => second.opened.length === 1);
  await set(ref(db, "a"), 2);
  expect(second.actions).toBe("p");
  expect(second.urls[0]).toContain("ns=demo-x");
  second.refusing = true;
  second.last.close();
  await until("voltar ao do app", () => first.opened.length === 2);
}, LIMIT);

test("responde ao sinal de vida, e não volta quando o servidor manda parar", async () => {
  undo.push(hurry(10));
  const server = fake(), db = connect(server);
  await set(ref(db, "a"), 1);
  server.control("p", {});
  await until("a resposta", () => server.heard("o"));
  server.control("s", "chega");
  await Bun.sleep(500);
  expect(server.opened.length).toBe(1);
}, LIMIT);

test("mensagem grande vai e vem em pedaços, sem partir um emoji", async () => {
  const server = fake(), db = connect(server), big = "😀".repeat(20_000), back = "é😀".repeat(9000), values: unknown[] = [];
  await Promise.all([set(ref(db, "a"), big), set(ref(db, "a"), "x" + big)]);
  expect(server.frames.map((frame) => frame.d.b["d"] === big || frame.d.b["d"] === "x" + big)).toEqual([true, true]);
  expect(server.raw.every((text) => text.length <= 16_384 && !text.includes("\ufffd"))).toBe(true);
  onValue(ref(db, "b"), (snapshot) => { values.push(snapshot.val()); });
  await until("escutar", () => server.actions.endsWith("q"));
  const whole = JSON.stringify({ t: "d", d: { a: "d", b: { p: "b", d: back } } }), parts = whole.match(/[^]{1,9000}/gu) ?? [];
  server.last.send(String(parts.length));
  for (const part of parts) server.last.send(part);
  await until("a mensagem em pedaços", () => values.includes(back));
}, LIMIT);

test("conexão que morre calada é percebida em 1 minuto", async () => {
  undo.push(hurry(10));
  const server = fake(), db = connect(server);
  await set(ref(db, "a"), 1);
  server.mute = true; // a conexão continua aberta, e ninguém responde
  const asking = await until("perguntar se está aí", () => server.heard("p"));
  server.mute = false;
  const leaving = await until("desistir da conexão morta", () => server.opened.length === 2);
  expect(asking).toBeWithin(4000, 9000);
  expect(asking + leaving).toBeGreaterThan(5500);
  await set(ref(db, "a"), 2);
}, LIMIT);

test("o que o banco não aceita é recusado antes de ir ao servidor", () => {
  const server = fake(), db = connect(server);
  for (const act of [() => ref(db, "a.b"), () => set(ref(db, "a"), undefined), () => set(ref(db, "a"), Number.NaN), () => update(ref(db, "a"), { b: 1, "b/c": 2 })]) expect(act).toThrow(FirebaseError);
  expect(server.opened.length).toBe(0);
});
