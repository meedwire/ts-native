/**
 * What serves the HTTP/1 connections of an `allowHTTP1` server. In Node the HTTP/1 code runs on the http2 server itself; here
 * that code reads a `Server` by its layout, which an http2 server does not have.
 */
import { __ntsc_http_IncomingMessage, __ntsc_http_Server, __ntsc_http_ServerResponse } from "native:http";
import type { __ntsc_net_Server } from "native:net";

/**
 * The listener of 'request' is one for both protocols, and what an `Http2ServerRequest` computes (a getter, read by calling
 * `__ntsc_get_x`) an `IncomingMessage` keeps in a field. These answer both ways, the HTTP/2-only members with `undefined`.
 */
class __NtscHttp2Http1Request extends __ntsc_http_IncomingMessage {
  __ntsc_get_aborted(): unknown { return this.aborted; }
  __ntsc_get_complete(): unknown { return this.complete; }
  __ntsc_get_headers(): unknown { return this.headers; }
  __ntsc_get_httpVersion(): unknown { return this.httpVersion; }
  __ntsc_get_httpVersionMajor(): unknown { return this.httpVersionMajor; }
  __ntsc_get_httpVersionMinor(): unknown { return this.httpVersionMinor; }
  __ntsc_get_method(): unknown { return this.method; }
  __ntsc_get_rawHeaders(): unknown { return this.rawHeaders; }
  __ntsc_get_rawTrailers(): unknown { return this.rawTrailers; }
  __ntsc_get_socket(): unknown { return this.socket; }
  __ntsc_get_trailers(): unknown { return this.trailers; }
  __ntsc_get_url(): unknown { return this.url; }
  __ntsc_set_method(value: string): void { this.method = value; }
  __ntsc_set_url(value: string): void { this.url = value; }
  __ntsc_get_authority(): undefined { return undefined; }
  __ntsc_get_scheme(): undefined { return undefined; }
  __ntsc_get_stream(): undefined { return undefined; }
}

class __NtscHttp2Http1Response extends __ntsc_http_ServerResponse {
  __ntsc_get__header(): unknown { return this._header; }
  __ntsc_get_finished(): unknown { return this.finished; }
  __ntsc_get_socket(): unknown { return this.socket; }
  __ntsc_get_sendDate(): unknown { return this.sendDate; }
  __ntsc_get_statusCode(): unknown { return this.statusCode; }
  __ntsc_get_statusMessage(): unknown { return this.statusMessage; }
  __ntsc_get_writable(): unknown { return this.writable; }
  __ntsc_set_sendDate(value: boolean): void { this.sendDate = value; }
  __ntsc_set_statusCode(value: number): void { this.statusCode = value; }
  __ntsc_set_statusMessage(value: string): void { this.statusMessage = value; }
  __ntsc_get_stream(): undefined { return undefined; }
}

/**
 * An HTTP/1 server that never listens: its events and listeners are those of the http2 server (`owner`). As in Node, no
 * keep-alive timeout and no demand for a `Host`.
 */
export class __NtscHttp2Http1Server extends __ntsc_http_Server {
  owner: __ntsc_net_Server | null = null;

  constructor() {
    super({ keepAliveTimeout: 0, requireHostHeader: false, IncomingMessage: __NtscHttp2Http1Request, ServerResponse: __NtscHttp2Http1Response });
  }

  emit(eventName: string, ...args: unknown[]): boolean {
    return this.owner === null ? super.emit(eventName, ...args) : this.owner.emit(eventName, ...args);
  }

  listenerCount(eventName: string, listener?: unknown): number {
    return this.owner === null ? super.listenerCount(eventName, listener) : this.owner.listenerCount(eventName, listener);
  }
}
