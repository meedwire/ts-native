// native:http2 como o Node: (1) setLocalWindowSize como o nghttp2: encolher a
// janela nao encolhe o que o par ainda enxerga (recv_reduction), crescer de
// volta compensa a reducao primeiro; (2) a mensagem de ERR_INVALID_ARG_TYPE dos
// validadores ("of type object", "of type string or an instance of URL or
// Object"). Comparado com o Node.
import http2 from "native:http2";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import "native:string";

function show(label: string, state: http2.SessionState): void {
  console.log(label + " effective=" + state.effectiveLocalWindowSize + " local=" + state.localWindowSize + " remote=" + state.remoteWindowSize);
}

function msg(run: () => void): string {
  try { run(); return "no throw"; } catch (error) { return error instanceof Error ? error.message : "other"; }
}
console.log(msg(() => { http2.createServer("x" as never); }));
console.log(msg(() => { http2.createSecureServer("x" as never); }));
console.log(msg(() => { http2.connect("http://localhost:1", 5 as never); }));
console.log(msg(() => { http2.connect(5 as never); }));

const server = http2.createServer();
server.listen(0, (): void => {
  const client = http2.connect("http://localhost:" + (server.address() as AddressInfo).port);
  client.on("connect", (): void => {
    show("initial", client.state);
    client.setLocalWindowSize(20);
    show("shrunk to 20", client.state);
    client.setLocalWindowSize(1 << 20);
    show("grown to 2^20", client.state);
    client.setLocalWindowSize(65535);
    show("back to 65535", client.state);
    console.log("done");
    server.close();
    client.close();
  });
});
