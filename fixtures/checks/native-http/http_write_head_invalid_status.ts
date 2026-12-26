// writeHead takes any value as the status code, as in Node (`statusCode |= 0`),
// and a code outside 100..999 throws RangeError "Invalid status code: %s" with
// the ORIGINAL value in util.format's %s form. A string code that converts is
// valid. Compared with Node.
import http from "native:http";
import { console } from "native:console";
import type { ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "native:string";

function tryStatus(res: ServerResponse, value: unknown): void {
  try {
    // @ts-expect-error: a status code of any type on purpose (Node accepts it)
    res.writeHead(value);
    console.log("accepted");
  } catch (error) {
    if (error instanceof RangeError) console.log(error.name + ": " + error.message);
    else console.log("other error");
  }
}

const server = http.createServer((req, res): void => {
  tryStatus(res, -1);
  tryStatus(res, Infinity);
  tryStatus(res, NaN);
  tryStatus(res, -0);
  tryStatus(res, {});
  tryStatus(res, { a: 1, "b-c": "x", nested: { deep: true } });
  tryStatus(res, 99);
  tryStatus(res, 1000);
  tryStatus(res, "1000");
  tryStatus(res, null);
  tryStatus(res, undefined);
  tryStatus(res, true);
  tryStatus(res, []);
  tryStatus(res, [1, "two", [3]]);
  tryStatus(res, "this is not valid");
  tryStatus(res, "404 this is not valid either");
  tryStatus(res, "201");
  res.end("ok");
});
server.listen(0, "127.0.0.1", (): void => {
  const address = server.address() as AddressInfo;
  http.get({ host: "127.0.0.1", port: address.port }, (res): void => {
    console.log("client status " + res.statusCode + " " + res.statusMessage);
    res.resume();
    res.on("end", (): void => {
      server.close();
    });
  });
});
