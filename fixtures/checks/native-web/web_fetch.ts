// fetch against a server this program opens on its own machine: the answer, the body that goes and comes,
// redirects, failures and aborts, compared with Node's fetch.
import { console } from "native:console";
import "native:string";
import http from "native:http";
import { clearInterval, setInterval, setTimeout } from "native:timers";

const seen: string[] = [];
// "olá gzip" through gzip.
const packed = [31, 139, 8, 0, 0, 0, 0, 0, 0, 255, 203, 207, 57, 188, 80, 33, 189, 42, 179, 0, 0, 152, 4, 78, 23, 9, 0, 0, 0];

const server = http.createServer((request, response) => {
  const url = request.url ?? "";
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    seen.push(`${request.method} ${url}`);
    if (url === "/echo") {
      response.writeHead(201, "Feito", { "x-type": `${request.headers["content-type"]}`, "x-length": `${request.headers["content-length"]}` });
      response.end(`${request.method}:${body}:${request.headers["x-um"]}`);
    } else if (url.startsWith("/to/")) {
      response.writeHead(Number(url.slice(4, 7)), { location: url.slice(7) });
      response.end("moved");
    } else if (url === "/loop") {
      response.writeHead(302, { location: "/loop" });
      response.end();
    } else if (url === "/cookies") {
      response.writeHead(200, { "set-cookie": ["a=1; Expires=Wed, 09 Jun 2027 10:18:14 GMT", "b=2"], "x-many": ["1", "2"] });
      response.end();
    } else if (url === "/empty") {
      response.writeHead(204);
      response.end();
    } else if (url === "/gzip") {
      response.writeHead(200, { "content-encoding": "gzip" });
      response.end(new Uint8Array(packed));
    } else if (url === "/big") {
      response.writeHead(200);
      response.end("0123456789abcdef".repeat(200000));
    } else if (url === "/slow") {
      response.writeHead(200);
      response.write("first");
    } else if (url === "/drip") {
      response.writeHead(200, { "content-type": "text/plain" });
      let sent = 0;
      const drip = setInterval(() => {
        sent += 1;
        response.write(`part ${sent};`);
        if (sent === 3) {
          clearInterval(drip);
          response.end();
        }
      }, 15);
    } else if (url === "/endless") {
      response.writeHead(200);
      const block = "x".repeat(65536);
      const more = (): void => { while (response.write(block)) { /* until the socket is full */ } };
      response.on("drain", more);
      response.on("close", () => { seen.push("endless closed"); });
      more();
    } else if (url === "/never") {
      // No answer.
    } else {
      response.writeHead(url === "/missing" ? 404 : 200, { "content-type": "application/json" });
      response.end("{\"path\":\"" + url + "\"}");
    }
  });
});

async function failure(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    console.log(what, "no error");
  } catch (error) {
    console.log(what, error instanceof Error ? error.name + ": " + error.message : error);
  }
}

async function main(origin: string): Promise<void> {
  const first = await fetch(origin + "/a?b=c#d");
  console.log(first.status, first.ok, first.type, first.url === origin + "/a?b=c", first.redirected, first.headers.get("content-type"), first.bodyUsed);
  const value = await first.json();
  console.log(typeof value === "object" && value !== null && "path" in value ? value.path : "?", first.bodyUsed);
  const missing = await fetch(new URL("/missing", origin));
  console.log(missing.status, missing.ok, await missing.text());

  const posted = await fetch(origin + "/echo", { method: "post", body: "olá", headers: { "X-Um": "1" } });
  console.log(posted.status, posted.headers.get("x-type"), posted.headers.get("x-length"), await posted.text());
  const form = await fetch(new Request(origin + "/echo", { method: "PUT", body: new URLSearchParams({ a: "1 2" }) }));
  console.log(form.headers.get("x-type"), await form.text());
  const binary = await fetch(origin + "/echo", { method: "PUT", body: new Uint8Array([65, 66, 67]) });
  console.log(binary.headers.get("x-type"), await binary.text());

  const file = new FormData();
  file.append("campo", "á");
  file.append("arquivo", new File(["conteúdo"], "a.txt", { type: "text/plain" }));
  const sentForm = await (await fetch(origin + "/echo", { method: "POST", body: file })).text();
  console.log(sentForm.includes("name=\"campo\"\r\n\r\ná\r\n"), sentForm.includes("filename=\"a.txt\"\r\nContent-Type: text/plain\r\n\r\nconteúdo\r\n"));
  const blob = await (await fetch(origin + "/echo", { method: "POST", body: new Blob(["b"], { type: "a/b" }) })).blob();
  console.log(blob.size, await blob.text());

  const dripped = await fetch(origin + "/drip");
  let received = "";
  let chunks = 0;
  if (dripped.body !== null) {
    for await (const chunk of dripped.body) {
      received += new TextDecoder().decode(chunk);
      chunks += 1;
    }
  }
  console.log(received, chunks > 1, dripped.bodyUsed);
  const endless = await fetch(origin + "/endless");
  let size = 0;
  if (endless.body !== null) {
    for await (const chunk of endless.body) {
      size += chunk.length;
      if (size > 5000000) break;
    }
  }
  await new Promise<void>((resolve) => { setTimeout(() => resolve(), 50); });
  console.log(size > 5000000, seen.includes("endless closed"));

  const cookies = await fetch(origin + "/cookies");
  console.log(cookies.headers.getSetCookie().length, cookies.headers.getSetCookie().join(" | "), cookies.headers.get("x-many"));
  const empty = await fetch(origin + "/empty");
  console.log(empty.status, (await empty.text()).length);
  const head = await fetch(origin + "/a", { method: "HEAD" });
  console.log(head.status, head.headers.get("content-type"), (await head.text()).length);
  console.log(await (await fetch(origin + "/gzip")).text());
  const big = await (await fetch(origin + "/big")).arrayBuffer();
  console.log(big.byteLength, new Uint8Array(big)[3199999]);
  const many = await Promise.all(["/1", "/2", "/3", "/4", "/5"].map((path) => fetch(origin + path).then((response) => response.text())));
  console.log(many.join());

  const moved = await fetch(origin + "/to/302/x");
  console.log(moved.status, moved.redirected, moved.url === origin + "/x", await moved.text());
  for (const status of ["301", "303", "307", "308"]) {
    const sent = await fetch(origin + "/to/" + status + "/echo", { method: "POST", body: "corpo", headers: { "x-um": "1" } });
    console.log(status, sent.headers.get("x-type"), await sent.text());
  }
  const manual = await fetch(origin + "/to/302/x", { redirect: "manual" });
  console.log(manual.status, manual.headers.get("location"), manual.redirected, await manual.text());
  await failure("redirect error", () => fetch(origin + "/to/302/x", { redirect: "error" }));
  await failure("loop", () => fetch(origin + "/loop"));
  console.log(seen.filter((line) => line === "GET /loop").length);

  await failure("refused", () => fetch("http://127.0.0.1:1/"));
  await fetch("http://127.0.0.1:1/").catch((error: unknown) => {
    console.log("cause", error instanceof Error && error.cause instanceof Error && error.cause.message.length > 0);
  });
  await failure("scheme", () => fetch("ftp://127.0.0.1/"));
  await failure("url", () => fetch("nada"));
  await failure("signal", () => fetch(origin + "/a", { signal: AbortSignal.abort() }));
  await failure("reason", () => fetch(origin + "/a", { signal: AbortSignal.abort("porque sim") }));
  const late = new AbortController();
  setTimeout(() => late.abort(), 20);
  await failure("late", () => fetch(origin + "/never", { signal: late.signal }));
  await failure("timeout", () => fetch(origin + "/never", { signal: AbortSignal.timeout(20) }));
  const middle = new AbortController();
  const slow = await fetch(origin + "/slow", { signal: AbortSignal.any([middle.signal]) });
  console.log(slow.status);
  setTimeout(() => middle.abort(), 20);
  await failure("body", () => slow.text());

  // Never read: does not hold the program.
  const unread = await fetch(origin + "/a");
  console.log(unread.status);
  server.close();
  server.closeAllConnections();
}

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address !== null && typeof address === "object") void main("http://127.0.0.1:" + address.port);
});
