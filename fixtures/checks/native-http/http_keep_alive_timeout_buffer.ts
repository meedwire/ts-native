// server.keepAliveTimeoutBuffer (Node 22, default 1000): the idle keep-alive
// socket's own timeout is keepAliveTimeout plus the buffer. A raw client (no
// agent, which would close on the Keep-Alive hint itself) sees the server keep
// the connection open past keepAliveTimeout (100 ms; buffer 900 ms) and close
// it later. The option and the property set it. Compared with Node.
import http from "native:http";
import net from "native:net";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import type { AddressInfo } from "native:net";
import "native:string";

const plain = http.createServer();
const configured = http.createServer({ keepAliveTimeoutBuffer: 250 });
console.log("defaults " + plain.keepAliveTimeoutBuffer + " " + configured.keepAliveTimeoutBuffer);
configured.close();
plain.close();

const server = http.createServer((req, res): void => {
  res.end("ok");
});
server.keepAliveTimeout = 100;
server.keepAliveTimeoutBuffer = 900;
server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const client = net.connect({ host: "127.0.0.1", port }, (): void => {
    client.write("GET / HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n");
  });
  let response = "";
  let ended = false;
  let checked = false;
  client.setEncoding("utf8");
  client.on("data", (data: string): void => {
    response += data;
    if (!checked && response.indexOf("\r\n\r\nok") >= 0) {
      checked = true;
      console.log("response " + response.slice(0, 15) + " keep-alive " + (response.indexOf("Keep-Alive: timeout=0") >= 0));
      setTimeout((): void => {
        console.log("open at 300ms " + !ended);
      }, 300);
    }
  });
  client.on("end", (): void => {
    ended = true;
    console.log("server closed later");
    client.end();
    server.close();
  });
});
