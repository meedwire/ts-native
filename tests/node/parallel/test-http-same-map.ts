// Port of test/parallel/test-http-same-map.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: server.address() is an AddressInfo once listening.
// Out of reach: Node internals with no public API: V8 natives syntax (%-functions, --allow-natives-syntax).
// Flags: --allow_natives_syntax
import process from "native:process";
import "native:string";
import type { ClientRequest, IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server =
    http.createServer(onrequest).listen(0, common.localhostIPv4, () => next(0));

function onrequest(req: IncomingMessage, res: ServerResponse) {
  res.end('ok');
  onrequest.requests.push(req);
  onrequest.responses.push(res);
}
onrequest.requests = [];
onrequest.responses = [];

function next(n: number) {
  const { address: host, port } = server.address() as import("native:net").AddressInfo;
  const req = http.get({ host, port });
  req.once('response', (res: IncomingMessage) => onresponse(n, req, res));
}

function onresponse(n: number, req: ClientRequest, res: IncomingMessage) {
  res.resume();

  if (n < 3) {
    res.once('end', () => next(n + 1));
  } else {
    server.close();
  }

  onresponse.requests.push(req);
  onresponse.responses.push(res);
}
onresponse.requests = [];
onresponse.responses = [];

function allSame(list) {
  assert(list.length >= 2);
  // eslint-disable-next-line no-unused-vars
  for (const elt of list) eval('%DebugPrint(elt)');
  // eslint-disable-next-line no-unused-vars
  for (const elt of list) assert(eval('%HaveSameMap(list[0], elt)'));
}

process.on('exit', () => {
  eval('%CollectGarbage(0)');
  // TODO(bnoordhuis) Investigate why the first IncomingMessage ends up
  // with a deprecated map.  The map is stable after the first request.
  allSame(onrequest.requests.slice(1));
  allSame(onrequest.responses);
  allSame(onresponse.requests);
  allSame(onresponse.responses);
});
