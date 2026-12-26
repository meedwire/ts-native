// native:https: https.Server exposes ALPNProtocols (the ALPN wire list as a Buffer,
// 'http/1.1' by default, undefined with ALPNCallback) and ALPNCallback, and rejects
// the two together, as in Node. Compared with Node.
import https from "native:https";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key } from "../native-tls/tls_keys.ts";

function show(name: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) console.log(name + " threw " + error.name + " " + (error as Error & { code?: string }).code + " " + error.message);
  }
}

const listener = (): void => {};
const callback = (): undefined => undefined;

show("default", (): void => {
  const server = https.createServer();
  console.log("default alpn=" + server.ALPNProtocols?.toString("hex") + " cb=" + typeof server.ALPNCallback + " request=" + server.listeners("request").length);
});
show("listener", (): void => {
  const server = https.createServer(listener);
  console.log("listener alpn=" + server.ALPNProtocols?.toString("hex") + " same=" + (server.listeners("request")[0] === listener));
});
show("protocols", (): void => {
  const server = https.createServer({ key: agent1Key, cert: agent1Cert, ALPNProtocols: ["h2", "http/1.1"] });
  console.log("protocols alpn=" + server.ALPNProtocols?.toString("hex"));
});
show("bytes", (): void => {
  const server = https.createServer({ ALPNProtocols: Buffer.from([2, 0x68, 0x32]) });
  console.log("bytes alpn=" + server.ALPNProtocols?.toString("hex"));
});
show("callback", (): void => {
  const server = https.createServer({ ALPNCallback: callback });
  console.log("callback alpn=" + server.ALPNProtocols + " same=" + (server.ALPNCallback === callback));
});
show("both", (): void => {
  https.createServer({ ALPNCallback: callback, ALPNProtocols: ["http/1.1"] });
  console.log("both accepted");
});
