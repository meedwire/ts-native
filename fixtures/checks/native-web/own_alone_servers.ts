// The servers of own_alone.ts, run by Bun in a process of their own: says the addresses in the first line and goes until it is ended.
import { goodCert, goodKey, middleCert } from "../native-tls/tls_attack_keys.ts";

const plain = Bun.listen<{ rest: Timer | undefined }>({
  hostname: "127.0.0.1", port: 0,
  socket: {
    open(socket): void { socket.data = { rest: undefined }; },
    data(socket, chunk): void {
      const text = chunk.toString("latin1");
      clearTimeout(socket.data.rest);
      if (text.startsWith("GET /big ")) {
        socket.write("HTTP/1.1 200 OK\r\nContent-Length: 67108864\r\n\r\n" + "x".repeat(8388608));
        return;
      }
      const body = "heard " + text.slice(0, text.indexOf(" "));
      socket.write("HTTP/1.1 200 OK\r\nContent-Length: " + body.length + "\r\n\r\n" + body);
      // It says nothing of how long it waits.
      socket.data.rest = setTimeout(() => { socket.end(); }, 200);
    },
  },
});
const secure = Bun.serve({
  hostname: "127.0.0.1", port: 0, tls: { key: goodKey, cert: goodCert + middleCert },
  fetch(request, server): Response | undefined { return server.upgrade(request) ? undefined : new Response("safe"); },
  websocket: { message(socket, message): void { socket.send("heard " + String(message)); } },
});
console.log([`http://127.0.0.1:${plain.port}`, `https://localhost:${secure.port}`, `wss://localhost:${secure.port}/`].join(" "));
