// Typed port of Node's test/common/websocket-server.js (v22.22.2): a minimal
// WebSocket server over an http server's 'upgrade' event.
import http from "native:http";
import crypto from "native:crypto";
import process from "native:process";
import { console } from "native:console";
import { Buffer } from "native:buffer";
import { Set } from "native:set";
import "native:string";
import * as common from "./index.ts";

if (!common.hasCrypto)
  common.skip("missing crypto");

type Duplex = import("native:stream").Duplex;

export default class WebSocketServer {
  port: number;
  server: http.Server;
  clients: Set<Duplex>;

  constructor({
    port = 0,
    server,
  }: { port?: number; server?: http.Server }) {
    this.port = port;
    this.server = server || http.createServer();
    this.clients = new Set<Duplex>();

    this.server.on("upgrade", this.handleUpgrade.bind(this));
  }

  start(): Promise<void> {
    return new Promise<void>((resolve: () => void): void => {
      this.server.listen(this.port, (): void => {
        this.port = (this.server.address() as import("native:net").AddressInfo).port;
        resolve();
      });
    }).catch((err: unknown): void => {
      console.error("Failed to start WebSocket server:", err);
    });
  }

  handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): void {
    const key = req.headers["sec-websocket-key"];
    const acceptKey = this.generateAcceptValue(key);
    const responseHeaders = [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${acceptKey}`,
    ];

    socket.write(responseHeaders.join("\r\n") + "\r\n\r\n");
    this.clients.add(socket);

    socket.on("data", (buffer: Buffer): void => {
      const opcode = buffer[0]! & 0x0f;

      if (opcode === 0x8) {
        // Send a minimal close frame in response:
        socket.write(Buffer.from([0x88, 0x00]));
        socket.end();
        this.clients.delete(socket);
        return;
      }

      socket.write(this.encodeMessage("Hello from server!"));
    });

    socket.on("close", (): void => {
      this.clients.delete(socket);
    });

    socket.on("error", (err: Error): void => {
      console.error("Socket error:", err);
      this.clients.delete(socket);
    });
  }

  generateAcceptValue(secWebSocketKey: string | string[] | undefined): string {
    return crypto
      .createHash("sha1")
      .update(secWebSocketKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11", "binary")
      .digest("base64");
  }

  decodeMessage(buffer: Buffer): string {
    const secondByte = buffer[1]!;
    const length = secondByte & 127;
    const maskStart = 2;
    const dataStart = maskStart + 4;
    const masks = buffer.slice(maskStart, dataStart);
    const data = buffer.slice(dataStart, dataStart + length);
    const result = Buffer.alloc(length);

    for (let i = 0; i < length; i++) {
      result[i] = data[i]! ^ masks[i % 4]!;
    }

    return result.toString();
  }

  encodeMessage(message: string): Buffer {
    const msgBuffer = Buffer.from(message);
    const length = msgBuffer.length;
    const frame = [0x81];

    if (length < 126) {
      frame.push(length);
    } else if (length < 65536) {
      frame.push(126, (length >> 8) & 0xff, length & 0xff);
    } else {
      throw new Error("Message too long");
    }

    return Buffer.concat([Buffer.from(frame), msgBuffer]);
  }
}
