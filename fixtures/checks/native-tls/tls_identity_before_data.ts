// native:tls, regressão de SEGURANÇA: nenhum byte de aplicação sai antes de o par ser
// aceito. O servidor conta os bytes de aplicação que recebe. Um cliente cujo
// checkServerIdentity rejeita escreve ANTES do handshake (a escrita fica pendente) e
// também no 'secure'; o servidor tem de receber 0 bytes. Um segundo cliente, que aceita
// o par, prova que a contagem funciona (recebe os bytes). Igual ao Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import { agent1Cert, agent1Key, ca1Cert } from "./tls_keys.ts";

const lines: string[] = [];
let received = 0;

// Only the bytes matter: whether the server even reports a connection for the rejected
// client depends on how far the handshake got, so no per-connection line is printed.
const server = tls.createServer({ key: agent1Key, cert: agent1Cert }, (socket: TLSSocket): void => {
  socket.on("data", (chunk: Buffer): void => { received += chunk.length; });
  socket.on("error", (): void => {});
});

function finish(): void {
  lines.push("accepted: server received " + received + " application bytes");
  server.close();
  let at = 0;
  while (at < lines.length) { console.log(lines[at]); at += 1; }
}

function accepted(port: number): void {
  const socket = tls.connect({ port, host: "127.0.0.1", servername: "agent1", ca: ca1Cert }, (): void => {
    lines.push("accepted: secureConnect authorized=" + socket.authorized);
    // Handshake time varies by machine: let the server drain from here, not from the start.
    setTimeout((): void => { socket.destroy(); setTimeout(finish, 300); }, 300);
  });
  socket.write("hello before handshake");
  socket.on("error", (): void => {});
}

function rejected(port: number): void {
  const socket = tls.connect({
    port, host: "127.0.0.1", servername: "agent1", ca: ca1Cert,
    checkServerIdentity: (host: string): Error | undefined => new Error("identity rejected for " + host),
  }, (): void => { lines.push("rejected: secureConnect (should not happen)"); });
  socket.write("secret before handshake");
  socket.on("secure", (): void => { socket.write("secret at secure"); });
  socket.on("error", (error: Error): void => { lines.push("rejected: client error=" + error.message); });
  socket.on("close", (hadError: boolean): void => {
    lines.push("rejected: client close hadError=" + hadError + " destroyed=" + socket.destroyed);
    // Let the server drain whatever the rejected client may have sent.
    setTimeout((): void => {
      lines.push("rejected: server received " + received + " application bytes");
      accepted(port);
    }, 300);
  });
}

server.listen(0, "127.0.0.1", (): void => {
  rejected((server.address() as AddressInfo).port);
});
