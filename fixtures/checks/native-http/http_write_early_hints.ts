// writeEarlyHints as in Node 22: hints.link (a string, or an array joined with
// ", ") is validated and sent as one Link line, the other hints after it; an
// empty array or no link sends nothing; a bad link format throws
// ERR_INVALID_ARG_VALUE. The client sees each 103 as an 'information' event.
// Compared with Node.
import http from "native:http";
import { console } from "native:console";
import type { InformationEvent, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "native:string";

function tryHints(res: ServerResponse, hints: Record<string, string | string[]>): void {
  try {
    res.writeEarlyHints(hints);
  } catch (error) {
    if (error instanceof TypeError) console.log("throws " + ("code" in error ? String(error.code) : "?") + ": " + error.message);
    else console.log("other error");
  }
}

const server = http.createServer((req, res): void => {
  tryHints(res, { link: "</styles.css>; rel=preload; as=style" });
  tryHints(res, { link: ["</a.js>; rel=preload; as=script", "</b.css>; rel=preload; as=\"style\""], "x-trace": "1" });
  tryHints(res, { link: [] });
  tryHints(res, { "x-only": "no link" });
  tryHints(res, { link: "</>; " });
  tryHints(res, { link: ["</ok>", "not a link"] });
  res.end("done");
});
server.listen(0, "127.0.0.1", (): void => {
  const address = server.address() as AddressInfo;
  const req = http.request({ host: "127.0.0.1", port: address.port, path: "/" });
  req.on("information", (info: InformationEvent): void => {
    console.log("information " + info.statusCode + " link=" + info.headers.link + " x-trace=" + info.headers["x-trace"]);
  });
  req.on("response", (res): void => {
    let body = "";
    res.on("data", (chunk: string): void => { body += chunk; });
    res.setEncoding("utf8");
    res.on("end", (): void => {
      console.log("response " + res.statusCode + " " + body);
      server.close();
    });
  });
  req.end();
});
