// A keep-alive agent and a server that writes each response and ends the
// connection at once: a request made from the previous response's callback
// must not get a free socket the server already ended (Node: a new socket, no
// "socket hang up"). Compared with Node.
import { console } from "native:console";
import http from "native:http";
import net from "native:net";
import type { IncomingMessage } from "native:http";
import type { AddressInfo, Socket } from "native:net";

const replies = [
  "HTTP/1.1 200 ok\r\nContent-Length: 0\r\n\r\n",
  "HTTP/1.1 200 ok\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
  "HTTP/1.1 200 ok\r\nContent-Length: 0\r\nConnection: keep-alive\r\n\r\n",
  "HTTP/1.0 200 ok\r\nContent-Length: 0\r\n\r\n",
];
let connections = 0;
const server = net.createServer((socket: Socket): void => {
  const index = connections;
  connections += 1;
  socket.write(replies[index]!);
  if (index !== 1 && index !== 3) socket.end();
});
server.listen(0, "127.0.0.1", (): void => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 5 });
  let made = 0;
  const next = (): void => {
    if (made === replies.length) {
      agent.destroy();
      server.close();
      console.log("KEEPALIVE_SERVER_END_DONE");
      return;
    }
    const label = made;
    made += 1;
    const req = http.get({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, agent: agent }, (res: IncomingMessage): void => {
      console.log(label + " status=" + res.statusCode + " keepAlive=" + String(req.shouldKeepAlive) + " reused=" + String(req.reusedSocket));
      next();
      res.resume();
    });
    req.on("error", (error: Error): void => {
      console.log(label + " error " + error.message);
    });
  };
  next();
});
