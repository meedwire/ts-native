// native:http2 respondWithFile/respondWithFD como o Node: opcoes invalidas lancam
// TypeError ERR_INVALID_ARG_VALUE (com `code`, `name` e a mensagem com o valor
// recebido formatado por util.inspect), 204/205/304 lancam ERR_HTTP2_PAYLOAD_FORBIDDEN,
// cabecalhos ja enviados e stream destruido lancam seus codigos. Comparado com o Node.
import http2 from "native:http2";
import { inspect } from "native:util";
import { console } from "native:console";
import "native:string";

function probe(label: string, run: () => void): void {
  try { run(); console.log(label + ": no throw"); } catch (error) {
    if (error instanceof Error) console.log(label + ": " + error.name + " | " + (error as Error & { code?: string }).code + " | " + error.message);
    else console.log(label + ": other");
  }
}

const none: { at?: number } = {};
const server = http2.createServer();
server.on("stream", (stream): void => {
  const file = "fixtures/checks/native-http2/respond_file_errors.ts";
  probe("offset boolean", () => stream.respondWithFile(file, {}, { offset: true as never }));
  probe("offset object", () => stream.respondWithFile(file, {}, { offset: none as never }));
  probe("length array", () => stream.respondWithFile(file, {}, { length: [] as never }));
  probe("statCheck number", () => stream.respondWithFile(file, {}, { statCheck: 1 as never }));
  probe("statCheck null", () => stream.respondWithFile(file, {}, { statCheck: null as never }));
  probe("fd boolean", () => stream.respondWithFD(true as never, {}));
  probe("fd null", () => stream.respondWithFD(null as never, {}));
  for (const status of [204, 205, 304]) probe("status " + status, () => stream.respondWithFile(file, { ":status": status }));
  console.log(inspect(true) + " " + inspect(null) + " " + inspect([]) + " " + inspect({}));
  stream.respond({ ":status": 200 });
  probe("sent", () => stream.respondWithFile(file, {}));
  stream.destroy();
  probe("destroyed", () => stream.respondWithFile(file, {}));
});
server.listen(0, (): void => {
  const client = http2.connect("http://localhost:" + (server.address() as { port: number }).port);
  const req = client.request();
  req.on("close", (): void => { client.close(); server.close(); console.log("done"); });
  req.end();
});
