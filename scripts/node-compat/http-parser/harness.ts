// The llhttp corpus (cases.json) through the ts-native parser, printed in the format of llhttp-oracle.cjs.
import { console } from "native:console";
import "native:string";
import { CASES } from "./cases.gen.ts";
import { __ntsc_http_Parser, __NTSC_HTTP_PARSER_REQUEST, __NTSC_HTTP_PARSER_RESPONSE } from "../../../packages/ts-native-compiler/src/features/http/runtime/parser.ts";

function q(text: string): string {
  let out = "\"";
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    const ch = text.slice(index, index + 1);
    if (ch === "\"") out = out + "\\\"";
    else if (ch === "\\") out = out + "\\\\";
    else if (code === 10) out = out + "\\n";
    else if (code === 13) out = out + "\\r";
    else if (code === 9) out = out + "\\t";
    else if (code < 32) out = out + "\\u000" + "0123456789abcdef".slice(code >> 4, (code >> 4) + 1).replace("0", "0") + "0123456789abcdef".slice(code & 15, (code & 15) + 1);
    else out = out + ch;
  }
  return out + "\"";
}

function list(items: string[]): string {
  const parts: string[] = [];
  for (const item of items) parts.push(q(item));
  return "[" + parts.join(",") + "]";
}

for (const testCase of CASES) {
  const parser = new __ntsc_http_Parser(testCase.response ? __NTSC_HTTP_PARSER_RESPONSE : __NTSC_HTTP_PARSER_REQUEST);
  parser.initialize(testCase.response ? __NTSC_HTTP_PARSER_RESPONSE : __NTSC_HTTP_PARSER_REQUEST, 0, testCase.lenient);
  const events: string[] = [];
  parser.onHeadersComplete = (): number => {
    const method = testCase.response ? "null" : q(parser.method);
    const url = testCase.response ? "null" : q(parser.url);
    const status = testCase.response ? String(parser.statusCode) : "null";
    const message = testCase.response ? q(parser.statusMessage) : "null";
    events.push("[\"hc\"," + parser.versionMajor + "," + parser.versionMinor + "," + list(parser.headers) + "," + method + "," + url + "," + status + "," + message + "," + parser.upgrade + "," + parser.shouldKeepAlive + "]");
    return testCase.skipBody ? 1 : 0;
  };
  parser.onBody = (bytes: string): void => {
    events.push("[\"body\"," + q(bytes) + "]");
  };
  parser.onMessageComplete = (): void => {
    if (parser.trailers.length > 0) events.push("[\"headers\"," + list(parser.trailers) + "]");
    events.push("[\"done\"]");
  };
  let failed = false;
  for (const chunk of testCase.chunks) {
    const used = parser.execute(chunk);
    if (used < 0) {
      events.push("[\"error\"," + q(parser.errorCode) + "," + q(parser.errorReason) + "," + parser.errorBytes + "]");
      failed = true;
      break;
    }
    events.push("[\"exec\"," + used + "]");
  }
  if (!failed && !parser.finish()) {
    events.push("[\"finish-error\"," + q(parser.errorCode) + "," + q(parser.errorReason) + "," + parser.errorBytes + "]");
  }
  console.log("[" + q(testCase.name) + ",[" + events.join(",") + "]]");
}
