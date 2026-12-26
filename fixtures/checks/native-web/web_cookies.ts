// The cookies of a program (RFC 6265bis) against a server it opens on its own machine: a session with
// `credentials: "include"`, what is refused, dates, redirects, a WebSocket, an EventSource and cookieStore.
import { console } from "native:console";
import "native:string";
import { Date } from "native:date";
import http from "native:http";
import { JSON } from "native:json";
import { createHash } from "native:crypto";
import net from "native:net";

const page = "https://loja.exemplo.com/conta/pedidos";

const server = http.createServer((request, response) => {
  const url = request.url ?? "";
  const sent = request.headers["cookie"] ?? "-";
  if (url.startsWith("/set?")) {
    response.writeHead(200, { "set-cookie": decodeURIComponent(url.slice(5)).split("|") });
    response.end();
  } else if (url === "/login") {
    response.writeHead(302, { location: "/area/home", "set-cookie": ["session=abc; Path=/; HttpOnly; SameSite=Lax", "step=1"] });
    response.end();
  } else if (url === "/events") {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${sent}\n\n`);
  } else {
    response.writeHead(200);
    response.end(sent);
  }
});

// A WebSocket server that only says, in the reason of its close, the cookies it got.
const sockets = net.createServer((socket) => {
  let input = "";
  socket.on("error", () => {});
  socket.on("data", (chunk) => {
    const whole = input.includes("\r\n\r\n");
    input += chunk.toString("latin1");
    if (whole || !input.includes("\r\n\r\n")) return;
    const header = (name: string): string => {
      const line = input.split("\r\n").find((text) => text.toLowerCase().startsWith(`${name}:`));
      return line === undefined ? "-" : line.slice(name.length + 1).trim();
    };
    const accept = createHash("sha1").update(`${header("sec-websocket-key")}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSet-Cookie: ws=1\r\n\r\n`);
    const reason = header("cookie");
    socket.end(new Uint8Array([0x88, reason.length + 2, 3, 232, ...new TextEncoder().encode(reason)]));
  });
});

async function refused(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    console.log(what, "no error");
  } catch (error) {
    console.log(what, error instanceof Error ? error.name + ": " + error.message : error);
  }
}

async function main(port: number): Promise<void> {
  const origin = `http://127.0.0.1:${port}`;
  const read = async (path: string, credentials: RequestCredentials = "include"): Promise<string> =>
    await (await fetch(origin + path, { credentials })).text();
  const set = async (...lines: string[]): Promise<void> => {
    await (await fetch(origin + "/set?" + encodeURIComponent(lines.join("|")), { credentials: "include" })).text();
  };
  const names = async (url: string): Promise<string> => (await cookieStore.getAll({ url })).map((item) => item.name).join(",");

  // A session: the answer of the redirect sets it, the next address already gets it.
  console.log("login", await read("/login"));
  console.log("modes", await read("/x"), await read("/x", "same-origin"), await read("/x", "omit"), await (await fetch(origin + "/x")).text());
  console.log("request", new Request(origin).credentials, new Request(new Request(origin, { credentials: "include" })).credentials,
    await (await fetch(new Request(origin + "/x", { credentials: "include" }))).text());
  console.log("own header", await (await fetch(origin + "/x", { credentials: "include", headers: { Cookie: "mine=1" } })).text());
  await fetch(origin + "/set?outside%3D1");
  console.log("not kept", await read("/x"));
  // The port is not part of whose a cookie is; the host is.
  console.log("other host", await (await fetch(`http://localhost:${port}/x`, { credentials: "include" })).text());

  // Paths: the longest first, and the default is the folder of the address.
  await set("deep=2; Path=/area/home", "area=3; Path=/area", "session=new; Path=/");
  console.log("paths", await read("/area/home/x"), "|", await read("/areas"), "|", await read("/area"));
  // It ends: Max-Age counts more than Expires.
  await set("deep=; Path=/area/home; Max-Age=0", "area=; Path=/area; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "live=1; Max-Age=100; Expires=Thu, 01 Jan 1970 00:00:00 GMT", "bad=1; Max-Age=1x");
  console.log("ended", await read("/area/home"));
  cookieStore.clear();

  // What is refused or read in its own way.
  const lines = ["=novalue", "nameless", "  spaced  =  a b  ; Path=/", "eq=a=b", "", "=", "__Secure-a=1", "__Host-b=1; Secure; Domain=exemplo.com",
    "__Host-c=1; Secure; Path=/", "none=1; SameSite=None", "far=1; Domain=exemplo.com", "ip=1; Domain=127.0.0.1", "big=" + "x".repeat(4094)];
  for (const line of lines) await set(line);
  console.log("read", await read("/x"));
  cookieStore.clear();

  // Dates, in the ways that servers write them.
  const next = new Date().getUTCFullYear() + 1;
  const year = (next % 100).toString();
  await set(`d1=1; Expires=Wed, 06 Jan ${next} 10:18:14 GMT`, `d2=1; Expires=Wednesday, 06-Jan-${year} 10:18:14 GMT`,
    `d3=1; Expires=Wed Jan  6 10:18:14 ${next}`, `d4=1; Expires=6 january ${next} 1:2:3`, "d5=1; Expires=30 Feb 2099 1:2:3", "d6=1; Expires=1 Jan 9999 0:0:0");
  const dated = await cookieStore.getAll({ url: origin });
  console.log("dates", dated.map((item) => item.expires === null ? "session" : item.name === "d6" ? "" + (item.expires < Date.now() + 34560000001)
    : new Date(item.expires).toISOString().slice(4, 19)).join(" "));
  cookieStore.clear();

  // cookieStore: a domain and the hosts under it.
  await cookieStore.set({ url: page, name: "token", value: "t1", domain: "exemplo.com", httpOnly: true, sameSite: "none" });
  await cookieStore.set({ url: page, name: "cart", value: "7", expires: Date.now() + 60000 });
  await cookieStore.set({ url: page, name: "old", value: "7", expires: Date.now() - 1 });
  console.log(JSON.stringify(await cookieStore.get({ url: page, name: "token" })));
  const cart = await cookieStore.get({ url: new URL(page), name: "cart" });
  console.log(cart !== null && cart.domain === null && cart.secure && cart.sameSite === "strict" && cart.expires !== null, await cookieStore.get({ url: page, name: "old" }));
  console.log("domains", await names(page), "|", await names("https://exemplo.com/"), "|", await names("https://api.exemplo.com/"), "|",
    await names("https://maisexemplo.com/"), "|", await names("http://exemplo.com/"));
  await refused("suffix", () => cookieStore.set({ url: page, name: "a", value: "1", domain: "com" }));
  await refused("foreign", () => cookieStore.set({ url: page, name: "a", value: "1", domain: "outro.com" }));
  await refused("character", () => cookieStore.set({ url: page, name: "a", value: "1;2" }));
  await refused("prefix", () => cookieStore.set({ url: page, name: "__Host-a", value: "1", path: "/conta" }));

  // Kept from one run to the next.
  await cookieStore.set({ url: page, name: "tab", value: "a\tb=c" });
  const lasting = cookieStore.save();
  const all = cookieStore.save({ session: true });
  cookieStore.clear();
  console.log("cleared", await names(page) === "");
  cookieStore.restore(lasting);
  console.log("lasting", await names(page));
  cookieStore.restore(all + "garbage\n\t\t\t\t\t\n");
  console.log("all", await names(page), (await cookieStore.get({ url: page, name: "tab" }))?.value === "a\tb=c", await names("https://exemplo.com/"),
    cookieStore.save({ session: true }).length === all.length);
  await cookieStore.delete({ url: page, name: "token" });
  await cookieStore.delete({ url: page, name: "cart" });
  console.log("deleted", await names(page));
  await cookieStore.delete({ url: page, name: "token", domain: "exemplo.com" });
  console.log("deleted", await names(page));

  // The limit of a domain: the one nobody used for the longest time goes.
  cookieStore.clear();
  let index = 0;
  while (index < 200) {
    await cookieStore.set({ url: page, name: "n" + index, value: "1" });
    index += 1;
  }
  const many = await cookieStore.getAll({ url: page });
  console.log("limit", many.length, many[0]?.name);
  cookieStore.clear();

  await set("live=1");
  const source = new EventSource(origin + "/events", { withCredentials: true });
  await new Promise<void>((resolve) => {
    source.onmessage = (event) => {
      console.log("event source", event.data);
      source.close();
      resolve();
    };
  });
  await new Promise<void>((resolve) => { sockets.listen(0, "127.0.0.1", () => resolve()); });
  const place = sockets.address();
  if (place === null || typeof place === "string") return;
  const socket = new WebSocket(`ws://127.0.0.1:${place.port}/`);
  await new Promise<void>((resolve) => {
    socket.onclose = (event) => {
      console.log("socket", event.code, event.reason, "|", cookieStore.save({ session: true }).split("\n").length - 1);
      resolve();
    };
  });
  sockets.close();
}

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address === null || typeof address === "string") return;
  main(address.port).then(() => { server.close(); }, (error) => { console.log("failed", error); server.close(); });
});
