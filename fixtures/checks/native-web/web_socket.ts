// WebSocket against a server this program opens on its own machine: the handshake, messages of both kinds and
// sizes, the closing from each side, and what a bad server does, compared with Node's WebSocket.
import { console } from "native:console";
import "native:string";
import { Buffer } from "native:buffer";
import { createHash } from "native:crypto";
import net from "native:net";
import { setTimeout } from "native:timers";

const frame = (first: number, payload: Buffer): Buffer => {
  const size = payload.length;
  const head = size < 126 ? [first, size] : size < 65536 ? [first, 126, size >> 8, size & 255]
    : [first, 127, 0, 0, 0, 0, (size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255];
  return Buffer.concat([Buffer.from(head), payload]);
};
const goodbye = (code: number, reason: string): Buffer =>
  frame(0x88, Buffer.concat([Buffer.from([code >> 8, code & 255]), Buffer.from(reason)]));

const server = net.createServer((socket) => {
  let input = Buffer.alloc(0);
  let path = "";
  socket.on("error", () => {});
  const open = (request: string): void => {
    path = request.slice(5, request.indexOf(" ", 5));
    const header = (name: string): string => {
      const line = request.split("\r\n").find((text) => text.toLowerCase().startsWith(`${name}:`));
      return line === undefined ? "" : line.slice(name.length + 1).trim();
    };
    if (path === "refused") {
      socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    const accept = createHash("sha1").update(`${header("sec-websocket-key")}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    const asked = header("sec-websocket-protocol");
    const chosen = path === "other" ? "nenhum" : asked.length > 0 ? "dois" : "";
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${
      path === "liar" ? "bm90IGl0" : accept}\r\n${chosen.length > 0 ? `Sec-WebSocket-Protocol: ${chosen}\r\n` : ""}\r\n`);
    if (path === "echo?a=1") {
      const key = Buffer.from(header("sec-websocket-key"), "base64").length;
      socket.write(frame(0x81, Buffer.from(`${header("sec-websocket-version")} ${asked} ${key} ${header("upgrade")}`)));
    }
    if (path === "headers") {
      const names = ["origin", "x-loja", "x-lista", "cookie", "sec-websocket-protocol", "sec-websocket-version", "upgrade"];
      socket.write(frame(0x81, Buffer.from(names.map((name) => `${name}=${header(name)}`).join("; "))));
    }
    if (path === "server") socket.write(Buffer.concat([frame(0x81, Buffer.from("antes")), goodbye(4001, "até já")]));
    if (path === "nocode") socket.write(frame(0x88, Buffer.alloc(0)));
    if (path === "drop") socket.destroy();
    if (path === "badtext") socket.write(frame(0x81, Buffer.from([0xff, 0xfe])));
    if (path === "badbits") socket.write(frame(0xc1, Buffer.from("x")));
    if (path === "parts") {
      // "é" split between two frames, with a ping between them.
      socket.write(Buffer.concat([frame(0x01, Buffer.from([97, 0xc3])), frame(0x89, Buffer.from("p")), frame(0x80, Buffer.from([0xa9, 98]))]));
    }
  };
  const take = (): boolean => {
    if (path.length === 0) {
      const end = input.indexOf("\r\n\r\n");
      if (end < 0) return false;
      const request = input.toString("latin1", 0, end);
      input = input.subarray(end + 4);
      open(request);
      return true;
    }
    if (input.length < 6) return false;
    const short = input[1]! & 127;
    const at = short === 126 ? 4 : short === 127 ? 10 : 2;
    if (input.length < at + 4) return false;
    const size = short === 126 ? input.readUInt16BE(2) : short === 127 ? input.readUInt32BE(6) : short;
    if (input.length < at + 4 + size) return false;
    const payload = Buffer.alloc(size);
    for (let index = 0; index < size; index += 1) payload[index] = input[at + 4 + index]! ^ input[at + (index & 3)]!;
    const opcode = input[0]! & 15;
    input = input.subarray(at + 4 + size);
    if (opcode === 10) {
      socket.write(Buffer.concat([frame(0x81, Buffer.from(`pong ${payload.toString()}`)), goodbye(1000, "")]));
    } else if (opcode === 8) {
      if (path !== "server" && path !== "nocode" && path !== "parts") socket.write(frame(0x88, payload));
      socket.end();
    } else {
      socket.write(frame(0x80 + opcode, payload));
    }
    return true;
  };
  socket.on("data", (chunk: Buffer) => {
    input = Buffer.concat([input, chunk]);
    while (take()) { /* everything that is whole */ }
  });
});

const show = (event: MessageEvent<string | ArrayBuffer | Blob>): string => {
  const data = event.data;
  if (typeof data === "string") return data.length > 40 ? `text ${data.length}` : `text ${data}`;
  if (data instanceof ArrayBuffer) return `buffer ${new Uint8Array(data).join(",")}`;
  return `blob ${data.size} [${data.type}]`;
};

/** Opens a socket and tells its events until it closes. */
const talk = (name: string, address: string, options: string[] | WebSocketInit, act: (socket: WebSocket) => void): Promise<void> => new Promise((resolve) => {
  const socket = Array.isArray(options) && options.length === 0 ? new WebSocket(address) : new WebSocket(address, options);
  console.log(name, "state", socket.readyState, socket.binaryType, socket.bufferedAmount);
  socket.addEventListener("open", (event) => {
    console.log(name, event.type, socket.readyState, `[${socket.protocol}]`, `[${socket.extensions}]`);
    act(socket);
  });
  socket.addEventListener("message", (event) => { console.log(name, event.type, show(event)); });
  socket.onerror = (event) => { console.log(name, event.type); };
  socket.onclose = (event) => {
    console.log(name, event.type, event.code, `[${event.reason}]`, event.wasClean, socket.readyState);
    resolve();
  };
});

/** A handshake that fails: Node's WebSocket tells only the error (the standard has a close after it). */
const refused = (name: string, address: string, protocols: string[]): Promise<void> => new Promise((resolve) => {
  const socket = new WebSocket(address, protocols);
  socket.onopen = () => { console.log(name, "open"); };
  socket.onerror = (event) => {
    console.log(name, event.type);
    resolve();
  };
});

const fails = (name: string, run: () => void): void => {
  try {
    run();
    console.log(name, "no error");
  } catch (error) {
    console.log(name, error instanceof DOMException ? `${error.name} ${error.code}` : "another error");
  }
};

server.listen(0, "127.0.0.1", async () => {
  const address = server.address();
  const port = address !== null && typeof address === "object" ? address.port : 0;
  const base = `ws://127.0.0.1:${port}`;

  console.log(WebSocket.CONNECTING, WebSocket.OPEN, WebSocket.CLOSING, WebSocket.CLOSED);
  fails("scheme", () => { new WebSocket("ftp://127.0.0.1/"); });
  fails("address", () => { new WebSocket("nada"); });
  fails("fragment", () => { new WebSocket(`${base}/echo#x`); });
  fails("repeated", () => { new WebSocket(`${base}/echo`, ["a", "a"]); });
  fails("token", () => { new WebSocket(`${base}/echo`, "a b"); });

  await talk("echo", `http://127.0.0.1:${port}/echo?a=1`, ["um", "dois"], (socket) => {
    console.log(socket.url === `${base}/echo?a=1`);
    fails("code", () => { socket.close(1001); });
    fails("reason", () => { socket.close(1000, "é".repeat(62)); });
    socket.send("olá");
    let heard = 0;
    socket.addEventListener("message", () => {
      heard += 1;
      if (heard === 2) socket.close(3001, "tchau é");
    });
  });
  // The second argument as an object, as in Node: what a program sends beyond what the handshake needs.
  const once = (socket: WebSocket): void => { socket.addEventListener("message", (event) => {
    console.log(event.data);
    socket.close(1000);
  }); };
  await talk("record", `${base}/headers`, { headers: { Origin: "https://exemplo.com", "X-Loja": " um " } }, once);
  await talk("list", `${base}/headers`, { protocols: ["um", "dois"], headers: new Headers([["x-lista", "a"], ["X-Lista", "b"], ["Cookie", "c=1"]]) }, once);
  await talk("one", `${base}/headers`, { protocols: "dois" }, once);
  await talk("none", `${base}/headers`, {}, once);
  fails("broken line", () => { new WebSocket(`${base}/headers`, { headers: { "x-loja": "a\r\nHost: outro" } }); });
  fails("broken name", () => { new WebSocket(`${base}/headers`, { headers: { "x loja": "a" } }); });
  fails("broken protocol", () => { new WebSocket(`${base}/headers`, { protocols: ["a", "a"] }); });
  await talk("sizes", `${base}/sizes`, [], (socket) => {
    const sizes = [0, 1, 125, 126, 65535, 65536, 300000];
    let next = 0;
    const more = (): void => {
      if (next === sizes.length) {
        socket.close();
        console.log("closing", socket.readyState);
        socket.close(1000, "outra vez");
        return;
      }
      socket.send("a".repeat(sizes[next]!));
      next += 1;
    };
    socket.addEventListener("message", (event) => {
      const data = event.data;
      if (typeof data === "string") console.log(data === "a".repeat(sizes[next - 1]!));
      more();
    });
    more();
  });
  await talk("binary", `${base}/binary`, [], (socket) => {
    socket.send(new Uint8Array([1, 2, 255]));
    let heard = 0;
    socket.addEventListener("message", async (event) => {
      heard += 1;
      const data = event.data;
      if (heard === 1) {
        if (data instanceof Blob) console.log("bytes", new Uint8Array(await data.arrayBuffer()).join(","));
        socket.binaryType = "arraybuffer";
        socket.send(new Uint8Array([9, 8, 7]).buffer);
      } else if (heard === 2) {
        socket.send(new Blob(["blob"]));
      } else {
        socket.close(1000);
      }
    });
  });
  await talk("server", `${base}/server`, [], () => {});
  await talk("nocode", `${base}/nocode`, [], () => {});
  await talk("parts", `${base}/parts`, [], () => {});
  await talk("drop", `${base}/drop`, [], () => {});
  await talk("badtext", `${base}/badtext`, [], () => {});
  await talk("badbits", `${base}/badbits`, [], () => {});
  await refused("refused", `${base}/refused`, []);
  await refused("liar", `${base}/liar`, []);
  await refused("other", `${base}/other`, ["um"]);
  await refused("nobody", "ws://127.0.0.1:1/", []);

  // Node leaves this one closing for ever (the standard: the error, then the close with 1006).
  const early = new WebSocket(`${base}/echo`);
  fails("early", () => { early.send("x"); });
  early.close();
  console.log("early", early.readyState);
  setTimeout(() => { server.close(); }, 100);
});
