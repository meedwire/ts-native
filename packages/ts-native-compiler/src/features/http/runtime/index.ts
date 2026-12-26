/**
 * native:http — Node's http module (HTTP/1.1) built like Node's: the parser
 * (parser.ts, llhttp's behavior), IncomingMessage on native:stream's
 * Readable (incoming.ts), OutgoingMessage (outgoing.ts), the server
 * (server.ts), ClientRequest (client.ts) and the Agent pool (agent.ts), over
 * native:net's Socket and the event loop of native:process. Top-level names
 * carry the __ntsc_http_ prefix (runtime names are global) and are exported as
 * Node's.
 */
import { __ntsc_net_Socket } from "native:net";
import {
  __ntsc_http_METHODS,
  __ntsc_http_STATUS_CODES,
  __ntsc_http_is_token,
  __ntsc_http_type_error,
  __ntsc_http_utc_date,
  __ntsc_http_validate_header_name,
  __ntsc_http_validate_header_value,
} from "./common.ts";
import type { __NtscHttpListener } from "./common.ts";
import { __ntsc_http_IncomingMessage } from "./incoming.ts";
import { __ntsc_http_OutgoingMessage } from "./outgoing.ts";
import { __ntsc_http_Server, __ntsc_http_ServerResponse, __ntsc_http_connection_listener } from "./server.ts";
import { __ntsc_http_ClientRequest, __ntsc_http_get_request, __ntsc_http_request } from "./client.ts";
import { __ntsc_http_Agent, __ntsc_http_agent_state, __ntsc_http_copy_options, __ntsc_http_globalAgent } from "./agent.ts";
import { __ntsc_http_parser_pool } from "./parser.ts";

function __ntsc_http_createServer(optionsOrListener?: unknown, listener?: __NtscHttpListener): __ntsc_http_Server {
  return new __ntsc_http_Server(optionsOrListener, listener);
}

/** Node's setMaxIdleHTTPParsers: how many freed parsers the pool keeps. */
function __ntsc_http_setMaxIdleHTTPParsers(max: number): void {
  if (typeof max !== "number" || Math.floor(max) !== max || max < 1) {
    const error = new RangeError("The value of \"max\" is out of range. It must be >= 1 && <= 9007199254740991. Received " + max);
    (error as unknown as Record<string, unknown>)["code"] = "ERR_OUT_OF_RANGE";
    throw error;
  }
  __ntsc_http_parser_pool.max = max;
}

const __ntsc_http_maxHeaderSize = 16384;

const __ntsc_http = {
  METHODS: __ntsc_http_METHODS,
  STATUS_CODES: __ntsc_http_STATUS_CODES,
  Agent: __ntsc_http_Agent,
  ClientRequest: __ntsc_http_ClientRequest,
  IncomingMessage: __ntsc_http_IncomingMessage,
  OutgoingMessage: __ntsc_http_OutgoingMessage,
  Server: __ntsc_http_Server,
  ServerResponse: __ntsc_http_ServerResponse,
  createServer: __ntsc_http_createServer,
  validateHeaderName: __ntsc_http_validate_header_name,
  validateHeaderValue: __ntsc_http_validate_header_value,
  get: __ntsc_http_get_request,
  request: __ntsc_http_request,
  setMaxIdleHTTPParsers: __ntsc_http_setMaxIdleHTTPParsers,
  maxHeaderSize: __ntsc_http_maxHeaderSize,
  globalAgent: __ntsc_http_globalAgent,
};
__ntsc_http_agent_state.module = __ntsc_http;

export {
  __ntsc_http_Agent as Agent,
  __ntsc_http_ClientRequest as ClientRequest,
  __ntsc_http_IncomingMessage as IncomingMessage,
  __ntsc_http_METHODS as METHODS,
  __ntsc_http_OutgoingMessage as OutgoingMessage,
  __ntsc_http_STATUS_CODES as STATUS_CODES,
  __ntsc_http_Server as Server,
  __ntsc_http_ServerResponse as ServerResponse,
  __ntsc_net_Socket as Socket,
  __ntsc_http_createServer as createServer,
  __ntsc_http_get_request as get,
  __ntsc_http_globalAgent as globalAgent,
  __ntsc_http_maxHeaderSize as maxHeaderSize,
  __ntsc_http_request as request,
  __ntsc_http_setMaxIdleHTTPParsers as setMaxIdleHTTPParsers,
  __ntsc_http_validate_header_name as validateHeaderName,
  __ntsc_http_validate_header_value as validateHeaderValue,
  // Raw names for native:https and native:http2.
  __ntsc_http_Agent,
  __ntsc_http_STATUS_CODES,
  __ntsc_http_is_token,
  __ntsc_http_utc_date,
  __ntsc_http_ClientRequest,
  __ntsc_http_Server,
  __ntsc_http_connection_listener,
  __ntsc_http_copy_options,
  __ntsc_http_type_error,
};
export default __ntsc_http;
