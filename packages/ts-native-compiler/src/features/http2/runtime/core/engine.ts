/**
 * One HTTP/2 connection's state machine (RFC 9113): what nghttp2 does for
 * Node's http2 binding, in TS. It performs no I/O: the host feeds received
 * bytes to receive(), submits frames (request, respond, data, trailers, RST,
 * SETTINGS, PING, GOAWAY...) and writes what takeOutput() returns. Events come
 * back through the `host` callbacks, with nghttp2's codes (NGHTTP2_ERR_* for
 * library errors, the RFC's error codes for RST_STREAM and GOAWAY).
 */
import { Bytes } from "../../../tls/runtime/core/bytes";
import { appendFrame, Frame, FrameReader, frameRead32, frameWrite32, PREFACE } from "./frames";
import { HpackDecoder, HpackEncoder } from "./hpack";
import type { Header } from "./hpack";

export const H2E_DATA = 0;
export const H2E_HEADERS = 1;
export const H2E_PRIORITY = 2;
export const H2E_RST_STREAM = 3;
export const H2E_SETTINGS = 4;
export const H2E_PUSH_PROMISE = 5;
export const H2E_PING = 6;
export const H2E_GOAWAY = 7;
export const H2E_WINDOW_UPDATE = 8;
export const H2E_CONTINUATION = 9;
export const H2E_ALTSVC = 10;
export const H2E_ORIGIN = 12;

const H2E_FLAG_END_STREAM = 1;
const H2E_FLAG_ACK = 1;
const H2E_FLAG_END_HEADERS = 4;
const H2E_FLAG_PADDED = 8;
const H2E_FLAG_PRIORITY = 32;

/** NGHTTP2_MAX_PAYLOADLEN / NGHTTP2_DATA_PAYLOADLEN: HEADERS and DATA payloads nghttp2 builds, whatever the peer allows. */
const H2E_PAYLOAD_MAX = 16384;
/** NGHTTP2_MAX_PADLEN: the Pad Length byte and up to 255 bytes of padding. */
const H2E_MAX_PADLEN = 256;
/** Node's padding strategies (PADDING_STRATEGY_*; CALLBACK is ALIGNED). */
export const H2E_PADDING_NONE = 0;
export const H2E_PADDING_ALIGNED = 1;
export const H2E_PADDING_MAX = 2;

export const H2E_NO_ERROR = 0;
export const H2E_PROTOCOL_ERROR = 1;
export const H2E_INTERNAL_ERROR = 2;
export const H2E_FLOW_CONTROL_ERROR = 3;
export const H2E_STREAM_CLOSED = 5;
export const H2E_FRAME_SIZE_ERROR = 6;
export const H2E_REFUSED_STREAM = 7;
export const H2E_CANCEL = 8;
export const H2E_COMPRESSION_ERROR = 9;
export const H2E_ENHANCE_YOUR_CALM = 11;

// nghttp2's library error codes.
export const H2E_ERR_INVALID_ARGUMENT = -501;
export const H2E_ERR_PROTO = -505;
export const H2E_ERR_STREAM_ID_NOT_AVAILABLE = -509;
export const H2E_ERR_STREAM_CLOSED = -510;
export const H2E_ERR_STREAM_CLOSING = -511;
export const H2E_ERR_INVALID_STREAM_STATE = -514;
export const H2E_ERR_FRAME_SIZE_ERROR = -522;
export const H2E_ERR_HEADER_COMP = -523;
export const H2E_ERR_FLOW_CONTROL = -524;
export const H2E_ERR_HTTP_HEADER = -531;
export const H2E_ERR_REFUSED_STREAM = -533;
export const H2E_ERR_TOO_MANY_INFLIGHT_SETTINGS = -527;
export const H2E_ERR_PUSH_DISABLED = -528;
export const H2E_ERR_SETTINGS_EXPECTED = -536;
export const H2E_ERR_TOO_MANY_SETTINGS = -537;
export const H2E_ERR_BAD_CLIENT_MAGIC = -903;
export const H2E_ERR_FLOODED = -904;

// Header block categories (nghttp2_headers_category).
export const H2E_HCAT_REQUEST = 0;
export const H2E_HCAT_RESPONSE = 1;
export const H2E_HCAT_PUSH_RESPONSE = 2;
export const H2E_HCAT_HEADERS = 3;

// Stream states (nghttp2_stream_proto_state as Node reports them).
export const H2E_STATE_IDLE = 1;
export const H2E_STATE_OPEN = 2;
export const H2E_STATE_RESERVED_LOCAL = 3;
export const H2E_STATE_RESERVED_REMOTE = 4;
export const H2E_STATE_HALF_CLOSED_LOCAL = 5;
export const H2E_STATE_HALF_CLOSED_REMOTE = 6;
export const H2E_STATE_CLOSED = 7;

const H2E_MAX_STREAM_ID = 2147483647;
const H2E_MAX_WINDOW = 2147483647;

/** The seven settings of RFC 9113 §6.5.2 (and RFC 8441's), plus the unknown ones received or sent. */
export class Http2EngineSettings {
  headerTableSize: number;
  enablePush: number;
  maxConcurrentStreams: number;
  initialWindowSize: number;
  maxFrameSize: number;
  maxHeaderListSize: number;
  enableConnectProtocol: number;
  /** Other identifiers and values, in pairs. */
  custom: number[];
  constructor() {
    this.headerTableSize = 4096;
    this.enablePush = 1;
    this.maxConcurrentStreams = 4294967295;
    this.initialWindowSize = 65535;
    this.maxFrameSize = 16384;
    this.maxHeaderListSize = 4294967295;
    this.enableConnectProtocol = 0;
    this.custom = [];
  }
  copy(): Http2EngineSettings {
    const out = new Http2EngineSettings();
    out.headerTableSize = this.headerTableSize;
    out.enablePush = this.enablePush;
    out.maxConcurrentStreams = this.maxConcurrentStreams;
    out.initialWindowSize = this.initialWindowSize;
    out.maxFrameSize = this.maxFrameSize;
    out.maxHeaderListSize = this.maxHeaderListSize;
    out.enableConnectProtocol = this.enableConnectProtocol;
    for (let i = 0; i < this.custom.length; i++) out.custom.push(this.custom[i]);
    return out;
  }
  /** Applies one received or acknowledged entry. */
  set(id: number, value: number): void {
    if (id === 1) this.headerTableSize = value;
    else if (id === 2) this.enablePush = value;
    else if (id === 3) this.maxConcurrentStreams = value;
    else if (id === 4) this.initialWindowSize = value;
    else if (id === 5) this.maxFrameSize = value;
    else if (id === 6) this.maxHeaderListSize = value;
    else if (id === 8) this.enableConnectProtocol = value;
    else {
      for (let i = 0; i < this.custom.length; i += 2) {
        if (this.custom[i] === id) { this.custom[i + 1] = value; return; }
      }
      this.custom.push(id);
      this.custom.push(value);
    }
  }
}

/** The callbacks of a connection (nghttp2's, as node_http2.cc forwards them). */
export class Http2EngineHost {
  /** A header block: `flat` holds names and values in turn. */
  onHeaders: (id: number, category: number, flags: number, flat: string[], neverIndexed: string[]) => void;
  /** DATA payload bytes [start, start + length) of `payload`, valid only during the call. */
  onData: (id: number, payload: Bytes, start: number, length: number) => void;
  /** DATA with END_STREAM: the peer's side ended (before the stream may close). */
  onStreamEnd: (id: number) => void;
  onStreamClose: (id: number, code: number) => void;
  onSettings: () => void;
  /** A SETTINGS we sent was acknowledged (ack) or dropped with the connection (not ack). */
  onSettingsAck: (token: number, ack: boolean) => void;
  onPing: (payload: string) => void;
  onPingAck: (token: number, ack: boolean, payload: string) => void;
  onGoaway: (code: number, lastStreamId: number, opaque: string) => void;
  onPriority: (id: number, parent: number, weight: number, exclusive: boolean) => void;
  onFrameError: (id: number, type: number, code: number) => void;
  onInvalidFrame: (id: number, type: number, libraryCode: number) => void;
  onAltSvc: (id: number, origin: string, value: string) => void;
  onOrigin: (origins: string[]) => void;
  /** The stream's data is all sent and it asked for trailers (STREAM_OPTION_GET_TRAILERS). */
  onWantTrailers: (id: number) => void;
  /** A queued write of the stream went out whole. */
  onDataSent: (id: number, token: number) => void;
  /** Something was queued while no write was pending. */
  onWantWrite: () => void;
  constructor() {
    this.onHeaders = (): void => {};
    this.onData = (): void => {};
    this.onStreamEnd = (): void => {};
    this.onStreamClose = (): void => {};
    this.onSettings = (): void => {};
    this.onSettingsAck = (): void => {};
    this.onPing = (): void => {};
    this.onPingAck = (): void => {};
    this.onGoaway = (): void => {};
    this.onPriority = (): void => {};
    this.onFrameError = (): void => {};
    this.onInvalidFrame = (): void => {};
    this.onAltSvc = (): void => {};
    this.onOrigin = (): void => {};
    this.onWantTrailers = (): void => {};
    this.onDataSent = (): void => {};
    this.onWantWrite = (): void => {};
  }
}

/** What sending a queued frame does (nghttp2 applies it in on_frame_send). */
const H2E_EFFECT_NONE = 0;
/** END_STREAM went out: our side of the stream is closed. */
const H2E_EFFECT_END_STREAM = 1;
/** RST_STREAM went out: the stream closes with the code. */
const H2E_EFFECT_RST = 2;
/** The terminating GOAWAY went out: nothing more is sent. */
const H2E_EFFECT_TERMINATE = 3;
/** A WINDOW_UPDATE went out: the next one may be queued. */
const H2E_EFFECT_WINDOW_UPDATE = 4;

/** A frame waiting in the outbound queue. */
class Http2EngineFrame {
  type: number;
  flags: number;
  id: number;
  payload: Bytes | null;
  effect: number;
  code: number;
  /** A library error that keeps the frame from being sent (on_frame_not_send), 0 none. */
  failure: number;
  /** HEADERS that open the stream (a request), or a PUSH_PROMISE's promised stream. */
  opens: number;
  constructor(type: number, flags: number, id: number, payload: Bytes | null, effect: number, code: number) {
    this.type = type;
    this.flags = flags;
    this.id = id;
    this.payload = payload;
    this.effect = effect;
    this.code = code;
    this.failure = 0;
    this.opens = 0;
  }
}

/** nghttp2's get_error_code_from_lib_error_code: the RFC 9113 code of a library error. */
export function h2eErrorCodeFromLib(code: number): number {
  if (code === H2E_ERR_FRAME_SIZE_ERROR) return H2E_FRAME_SIZE_ERROR;
  if (code === H2E_ERR_HEADER_COMP) return H2E_COMPRESSION_ERROR;
  if (code === H2E_ERR_FLOW_CONTROL) return H2E_FLOW_CONTROL_ERROR;
  if (code === H2E_ERR_STREAM_CLOSED || code === H2E_ERR_STREAM_CLOSING) return H2E_STREAM_CLOSED;
  if (code === H2E_ERR_PROTO || code === H2E_ERR_HTTP_HEADER) return H2E_PROTOCOL_ERROR;
  if (code === H2E_ERR_REFUSED_STREAM) return H2E_REFUSED_STREAM;
  if (code === H2E_ERR_FLOODED) return H2E_ENHANCE_YOUR_CALM;
  return H2E_INTERNAL_ERROR;
}

/** One queued write of a stream: `bytes` from `offset`, the host's token for its callback. */
class Http2EngineChunk {
  bytes: Bytes;
  offset: number;
  token: number;
  constructor(bytes: Bytes, token: number) {
    this.bytes = bytes;
    this.offset = 0;
    this.token = token;
  }
}

export class Http2EngineStream {
  id: number;
  state: number;
  /** Our side ended (END_STREAM sent or RST). */
  localClosed: boolean;
  /** The peer's side ended (END_STREAM received or RST). */
  remoteClosed: boolean;
  closed: boolean;
  /** What the peer lets us send / what we let it send, RFC 9113 §6.9. */
  sendWindow: number;
  recvWindow: number;
  /** Received since the last WINDOW_UPDATE (what the peer has used of `recvWindow`). */
  recvUsed: number;
  /** Of that, what the application consumed and is not yet given back (consumed_size). */
  recvUnacked: number;
  /** A WINDOW_UPDATE of the stream is queued and not yet sent. */
  windowUpdateQueued: boolean;
  queue: Http2EngineChunk[];
  queueHead: number;
  /** The host ended the writable side: END_STREAM after the queue. */
  shutdown: boolean;
  /** HEADERS (or DATA) end the stream once the queue drains. */
  hasDataProvider: boolean;
  /** STREAM_OPTION_GET_TRAILERS: ask before ending. */
  wantTrailers: boolean;
  trailersAsked: boolean;
  /** Header blocks received (the first is the request / response). */
  blocks: number;
  /** The last block received was informational (1xx). */
  informational: boolean;
  weight: number;
  /** The HEADERS that opens it waits for a concurrency slot. */
  pendingOpen: Bytes | null;
  pendingOpenFlags: number;
  /** The priority fields of that HEADERS (PRIORITY flag), or null. */
  pendingOpenPriority: Bytes | null;
  /** END_STREAM is queued (sent with the next flush). */
  endQueued: boolean;
  /** RST_STREAM is queued: nothing else of the stream is sent. */
  rstPending: boolean;
  /** A promised (pushed) stream. */
  pushed: boolean;
  /** Which concurrency count holds it: 0 none, 1 incoming, 2 outgoing. */
  counted: number;
  /** Bytes of the request body received, and its declared content-length (-1 none). */
  received: number;
  contentLength: number;
  /** The request's method (a client's own request): HEAD and CONNECT change what a response may carry. */
  method: string;
  /** A 1xx came: a final response must follow before the stream ends. */
  expectFinal: boolean;
  constructor(id: number, sendWindow: number, recvWindow: number) {
    this.id = id;
    this.state = H2E_STATE_IDLE;
    this.localClosed = false;
    this.remoteClosed = false;
    this.closed = false;
    this.sendWindow = sendWindow;
    this.recvWindow = recvWindow;
    this.recvUsed = 0;
    this.recvUnacked = 0;
    this.windowUpdateQueued = false;
    this.queue = [];
    this.queueHead = 0;
    this.shutdown = false;
    this.hasDataProvider = false;
    this.wantTrailers = false;
    this.trailersAsked = false;
    this.blocks = 0;
    this.informational = false;
    this.weight = 16;
    this.pendingOpen = null;
    this.pendingOpenFlags = 0;
    this.pendingOpenPriority = null;
    this.endQueued = false;
    this.rstPending = false;
    this.pushed = false;
    this.counted = 0;
    this.received = 0;
    this.contentLength = -1;
    this.method = "";
    this.expectFinal = false;
  }
  queuedBytes(): number {
    let total = 0;
    for (let i = this.queueHead; i < this.queue.length; i++) total += this.queue[i].bytes.length - this.queue[i].offset;
    return total;
  }
}

class Http2EnginePending {
  token: number;
  payload: string;
  constructor(token: number, payload: string) {
    this.token = token;
    this.payload = payload;
  }
}

// nghttp2_helper.c's character classes.
function h2eTokenChar(code: number, lower: boolean): boolean {
  if (code >= 97 && code <= 122) return true;
  if (code >= 65 && code <= 90) return !lower;
  if (code >= 48 && code <= 57) return true;
  return code === 33 || code === 35 || code === 36 || code === 37 || code === 38 || code === 39 || code === 42 ||
    code === 43 || code === 45 || code === 46 || code === 94 || code === 95 || code === 96 || code === 124 || code === 126;
}

/** nghttp2_check_header_name: a lowercase token, after the `:` of a pseudo-header. */
function h2eValidName(name: string): boolean {
  let start = 0;
  if (name.byteLength > 0 && name.byteAt(0) === 58) {
    if (name.byteLength === 1) return false;
    start = 1;
  }
  if (name.byteLength === 0) return false;
  for (let i = start; i < name.byteLength; i++) {
    if (!h2eTokenChar(name.byteAt(i), true)) return false;
  }
  return true;
}

/** nghttp2_check_method. */
function h2eToken(value: string): boolean {
  if (value.byteLength === 0) return false;
  for (let i = 0; i < value.byteLength; i++) {
    if (!h2eTokenChar(value.byteAt(i), false)) return false;
  }
  return true;
}

/** nghttp2_check_path: visible ASCII and bytes from 0x80. */
function h2ePath(value: string): boolean {
  for (let i = 0; i < value.byteLength; i++) {
    const code = value.byteAt(i);
    if (code <= 32 || code === 127) return false;
  }
  return true;
}

/** nghttp2_check_authority. */
function h2eAuthority(value: string): boolean {
  for (let i = 0; i < value.byteLength; i++) {
    const code = value.byteAt(i);
    const ok = code >= 97 && code <= 122 || code >= 65 && code <= 90 || code >= 48 && code <= 57 ||
      code === 33 || code === 36 || code === 37 || code === 38 || code === 39 || code === 40 || code === 41 || code === 42 ||
      code === 43 || code === 44 || code === 45 || code === 46 || code === 58 || code === 59 || code === 61 || code === 64 ||
      code === 91 || code === 93 || code === 95 || code === 126;
    if (!ok) return false;
  }
  return true;
}

/** check_scheme: ALPHA *( ALPHA / DIGIT / "+" / "-" / "." ). */
function h2eScheme(value: string): boolean {
  if (value.byteLength === 0) return false;
  for (let i = 0; i < value.byteLength; i++) {
    const code = value.byteAt(i);
    const alpha = code >= 97 && code <= 122 || code >= 65 && code <= 90;
    if (i === 0 ? !alpha : !(alpha || code >= 48 && code <= 57 || code === 43 || code === 45 || code === 46)) return false;
  }
  return true;
}

/** nghttp2_check_header_value_rfc9113: HTAB, SP..~ and bytes from 0x80, no space or tab at either end. */
function h2eValue(value: string): boolean {
  for (let i = 0; i < value.byteLength; i++) {
    const code = value.byteAt(i);
    if (!(code === 9 || code >= 32 && code <= 126 || code >= 128)) return false;
  }
  if (value.byteLength > 0) {
    const first = value.byteAt(0);
    const last = value.byteAt(value.byteLength - 1);
    if (first === 32 || first === 9 || last === 32 || last === 9) return false;
  }
  return true;
}

export class Http2Engine {
  server: boolean;
  host: Http2EngineHost;
  reader: FrameReader;
  decoder: HpackDecoder;
  local: Http2EngineSettings;
  /** Settings we sent, applied when acknowledged. */
  pendingLocal: Http2EngineSettings[];
  pendingLocalTokens: number[];
  remote: Http2EngineSettings;
  remoteSettingsReceived: boolean;
  streams: Http2EngineStream[];
  nextStreamId: number;
  lastPeerStreamId: number;
  /** Connection flow control. */
  sendWindow: number;
  recvWindow: number;
  recvUnacked: number;
  /** Received bytes of the connection since the last WINDOW_UPDATE (nghttp2's recv_window_size). */
  effectiveRecv: number;
  /** nghttp2's recv_reduction: window taken back by setLocalWindowSize that the peer still sees as open. */
  recvReduction: number;
  windowUpdateQueued: boolean;
  prefaceNeeded: boolean;
  prefaceSeen: number;
  firstFrameSeen: boolean;
  /** Our client magic is still to be sent. */
  magicPending: boolean;
  /** HEADERS without END_HEADERS: the stream and block waiting for CONTINUATION. */
  continuationStream: number;
  continuationType: number;
  continuationFlags: number;
  continuationPromised: number;
  continuationBlock: Bytes | null;
  continuationWeight: number;
  continuations: number;
  /** The outbound queue: acknowledgements first, then everything else in order. */
  control: Http2EngineFrame[];
  urgent: Http2EngineFrame[];
  /** HEADERS that open a stream (requests, push responses): after the others (nghttp2's ob_syn). */
  syn: Http2EngineFrame[];
  terminateQueued: boolean;
  wantWrite: boolean;
  pings: Http2EnginePending[];
  goawaySent: boolean;
  goawayLastStreamId: number;
  goawayReceived: boolean;
  goawayReceivedLastStreamId: number;
  /** After a fatal or connection error: nothing more is read. */
  terminated: boolean;
  /** Nothing more is written after the terminating GOAWAY. */
  closedForWrite: boolean;
  /** Options. */
  maxHeaderListPairs: number;
  maxOutstandingPings: number;
  maxOutstandingSettings: number;
  maxReservedRemoteStreams: number;
  peerMaxConcurrentStreams: number;
  maxSettings: number;
  /** nghttp2's max_send_header_block_length: a longer header block is not sent. */
  maxSendHeaderBlockLength: number;
  /** Node's padding strategy (OnSelectPadding) for HEADERS, PUSH_PROMISE and DATA. */
  paddingStrategy: number;
  /**
   * Where the last takeOutput() is cut into the buffers Node hands the socket
   * (offsets after each): one per frame nghttp2 serializes, and a DATA frame as
   * its header, the Pad Length byte, each queued write it carries and the
   * padding (Http2Session::OnSendData). A stream that is not a libuv socket
   * gets them as separate writes (JSStreamSocket.doWrite).
   */
  pieces: number[];
  /** Streams the peer opened (1) or we opened (2) count against the concurrency limits. */
  incomingStreams: number;
  outgoingStreams: number;
  /** The header compressor (nghttp2's deflater: dynamic table, Huffman). */
  encoder: HpackEncoder;
  constructor(server: boolean, host: Http2EngineHost) {
    this.server = server;
    this.host = host;
    this.local = new Http2EngineSettings();
    this.pendingLocal = [];
    this.pendingLocalTokens = [];
    this.remote = new Http2EngineSettings();
    // nghttp2 assumes 100 concurrent streams until the peer's SETTINGS says otherwise.
    this.remote.maxConcurrentStreams = 100;
    this.remoteSettingsReceived = false;
    this.reader = new FrameReader(this.local.maxFrameSize, 16777216 + 9);
    this.decoder = new HpackDecoder(65536, 128, 4096);
    this.decoder.flagLimits = true;
    this.streams = [];
    this.nextStreamId = server ? 2 : 1;
    this.lastPeerStreamId = 0;
    this.sendWindow = 65535;
    this.recvWindow = 65535;
    this.recvUnacked = 0;
    this.effectiveRecv = 0;
    this.recvReduction = 0;
    this.windowUpdateQueued = false;
    this.prefaceNeeded = server;
    this.prefaceSeen = 0;
    this.firstFrameSeen = false;
    this.magicPending = !server;
    this.continuationStream = 0;
    this.continuationType = 0;
    this.continuationFlags = 0;
    this.continuationPromised = 0;
    this.continuationBlock = null;
    this.continuationWeight = -1;
    this.continuations = 0;
    this.control = [];
    this.urgent = [];
    this.syn = [];
    this.terminateQueued = false;
    this.wantWrite = false;
    this.pings = [];
    this.goawaySent = false;
    this.goawayLastStreamId = H2E_MAX_STREAM_ID;
    this.goawayReceived = false;
    this.goawayReceivedLastStreamId = H2E_MAX_STREAM_ID;
    this.terminated = false;
    this.closedForWrite = false;
    this.maxHeaderListPairs = 128;
    this.maxOutstandingPings = 10;
    this.maxOutstandingSettings = 1000;
    this.maxReservedRemoteStreams = 200;
    this.peerMaxConcurrentStreams = 100;
    this.maxSettings = 32;
    this.maxSendHeaderBlockLength = 65536;
    this.paddingStrategy = H2E_PADDING_NONE;
    this.pieces = [];
    this.incomingStreams = 0;
    this.outgoingStreams = 0;
    this.encoder = new HpackEncoder();
  }

  // --- streams ------------------------------------------------------------------------------

  find(id: number): Http2EngineStream | null {
    for (let i = 0; i < this.streams.length; i++) {
      if (this.streams[i].id === id) return this.streams[i];
    }
    return null;
  }

  private remove(stream: Http2EngineStream): void {
    let at = -1;
    for (let i = 0; i < this.streams.length; i++) {
      if (this.streams[i] === stream) { at = i; break; }
    }
    if (at < 0) return;
    for (let i = at; i < this.streams.length - 1; i++) this.streams[i] = this.streams[i + 1];
    this.streams.length = this.streams.length - 1;
  }

  private peerInitiated(id: number): boolean {
    return this.server ? id % 2 === 1 : id % 2 === 0;
  }

  /** Closes a stream once (nghttp2's on_stream_close), releasing its queue. */
  closeStream(stream: Http2EngineStream, code: number): void {
    if (stream.closed) return;
    stream.closed = true;
    stream.state = H2E_STATE_CLOSED;
    stream.localClosed = true;
    stream.remoteClosed = true;
    for (let i = stream.queueHead; i < stream.queue.length; i++) stream.queue[i].bytes.close();
    stream.queue = [];
    stream.queueHead = 0;
    if (stream.pendingOpen !== null) { stream.pendingOpen.close(); stream.pendingOpen = null; }
    if (stream.pendingOpenPriority !== null) { stream.pendingOpenPriority.close(); stream.pendingOpenPriority = null; }
    if (stream.counted === 1) this.incomingStreams--;
    else if (stream.counted === 2) this.outgoingStreams--;
    stream.counted = 0;
    this.remove(stream);
    this.host.onStreamClose(stream.id, code);
    this.openWaiting();
  }

  private maybeClose(stream: Http2EngineStream): void {
    if (stream.localClosed && stream.remoteClosed) this.closeStream(stream, H2E_NO_ERROR);
    else if (stream.localClosed) stream.state = H2E_STATE_HALF_CLOSED_LOCAL;
    else if (stream.remoteClosed) stream.state = H2E_STATE_HALF_CLOSED_REMOTE;
  }

  // --- output -------------------------------------------------------------------------------

  private schedule(): void {
    if (this.wantWrite) return;
    this.wantWrite = true;
    this.host.onWantWrite();
  }

  /** Queues a frame (the engine owns `payload` from now on). */
  private frame(target: Http2EngineFrame[], type: number, flags: number, id: number, payload: Bytes | null,
    effect: number = H2E_EFFECT_NONE, code: number = 0): void {
    if (this.closedForWrite || this.terminateQueued) { if (payload !== null) payload.close(); return; }
    target.push(new Http2EngineFrame(type, flags, id, payload, effect, code));
    this.schedule();
  }

  private serialize(out: Bytes, type: number, flags: number, id: number, payload: Bytes | null): void {
    if (payload === null) {
      const empty = new Bytes(1);
      appendFrame(out, type, flags, id, empty, 0, 0, 16777215);
      empty.close();
    } else {
      appendFrame(out, type, flags, id, payload, 0, payload.length, 16777215);
      payload.close();
    }
    this.piece(out);
  }

  /** Ends one of the buffers of the output (see `pieces`). */
  private piece(out: Bytes): void {
    const last = this.pieces.length > 0 ? this.pieces[this.pieces.length - 1] : 0;
    if (out.length > last) this.pieces.push(out.length);
  }

  /**
   * The padded payload length of a frame of `length` bytes (nghttp2's
   * session_call_select_padding with Node's OnSelectPadding): ALIGNED makes the
   * whole frame a multiple of 8 bytes, MAX pads to `maxPadded`.
   */
  private selectPadding(length: number, maxPadded: number): number {
    if (length >= maxPadded) return length;
    if (this.paddingStrategy === H2E_PADDING_MAX) return maxPadded;
    if (this.paddingStrategy !== H2E_PADDING_ALIGNED) return length;
    const rest = (length + 9) % 8;
    if (rest === 0) return length;
    const padded = length + 8 - rest;
    return padded < maxPadded ? padded : maxPadded;
  }

  /** A header block as HEADERS (or PUSH_PROMISE) and CONTINUATION frames within the peer's frame size. */
  private headerFrames(target: Http2EngineFrame[], type: number, flags: number, id: number, prefix: Bytes | null, block: Bytes,
    effect: number = H2E_EFFECT_NONE, opens: number = 0): void {
    if (block.length > this.maxSendHeaderBlockLength) {
      // session_prep_frame fails: the frame stays in the queue to fail when sent.
      if (this.closedForWrite || this.terminateQueued) { block.close(); if (prefix !== null) prefix.close(); return; }
      const failed = new Http2EngineFrame(type, flags, id, null, H2E_EFFECT_NONE, 0);
      failed.failure = H2E_ERR_FRAME_SIZE_ERROR;
      failed.opens = opens;
      target.push(failed);
      block.close();
      if (prefix !== null) prefix.close();
      this.schedule();
      return;
    }
    const max = H2E_PAYLOAD_MAX;
    const prefixLength = prefix === null ? 0 : prefix.length;
    // session_headers_add_pad: a block that fits one frame may be padded.
    const total = prefixLength + block.length;
    const padlen = this.paddingStrategy === H2E_PADDING_NONE || total >= H2E_PAYLOAD_MAX ? 0
      : this.selectPadding(total, total + H2E_MAX_PADLEN < H2E_PAYLOAD_MAX ? total + H2E_MAX_PADLEN : H2E_PAYLOAD_MAX) - total;
    if (padlen > 0) {
      const payload = new Bytes(total + padlen);
      payload.push(padlen - 1);
      if (prefix !== null) payload.append(prefix);
      payload.append(block);
      for (let i = 1; i < padlen; i++) payload.push(0);
      this.frame(target, type, flags | H2E_FLAG_END_HEADERS | H2E_FLAG_PADDED, id, payload, effect);
      if (prefix !== null) prefix.close();
      block.close();
      return;
    }
    let offset = 0;
    let first = true;
    while (first || offset < block.length) {
      const room = first ? max - prefixLength : max;
      const count = block.length - offset > room ? room : block.length - offset;
      const last = offset + count >= block.length;
      const payload = new Bytes(count + prefixLength + 1);
      if (first && prefix !== null) payload.append(prefix);
      if (count > 0) payload.append(block, offset, count);
      const frameFlags = first ? (flags & ~H2E_FLAG_END_HEADERS) | (last ? H2E_FLAG_END_HEADERS : 0) : (last ? H2E_FLAG_END_HEADERS : 0);
      this.frame(target, first ? type : H2E_CONTINUATION, frameFlags, id, payload, last ? effect : H2E_EFFECT_NONE);
      offset += count;
      first = false;
    }
    if (prefix !== null) prefix.close();
    block.close();
  }

  private encode(flat: string[], never: boolean[]): Bytes {
    const headers: Header[] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) headers.push({ name: flat[i], value: flat[i + 1] });
    return this.encoder.encode(headers, never);
  }

  /**
   * Everything ready to write (nghttp2_session_send): the client magic, the
   * queued frames (acknowledgements first), then DATA the windows allow. What a
   * frame does to its stream happens as it is written; a frame of a stream
   * closed meanwhile is dropped (Node does not report those).
   */
  takeOutput(): Bytes | null {
    this.wantWrite = false;
    this.pieces = [];
    const out = new Bytes();
    if (this.magicPending) {
      for (let i = 0; i < PREFACE.byteLength; i++) out.push(PREFACE.byteAt(i));
      this.magicPending = false;
      this.piece(out);
    }
    let progressed = true;
    while (progressed && !this.closedForWrite) {
      progressed = false;
      while ((this.urgent.length > 0 || this.control.length > 0 || this.syn.length > 0) && !this.closedForWrite) {
        const queue = this.urgent.length > 0 ? this.urgent : this.control.length > 0 ? this.control : this.syn;
        const frame = queue[0];
        for (let i = 0; i < queue.length - 1; i++) queue[i] = queue[i + 1];
        queue.length = queue.length - 1;
        this.sendFrame(out, frame);
        progressed = true;
      }
      if (!this.closedForWrite && this.produceData(out)) progressed = true;
    }
    if (this.closedForWrite) this.dropQueued();
    if (out.length === 0) { out.close(); return null; }
    return out;
  }

  private dropQueued(): void {
    for (let i = 0; i < this.urgent.length; i++) { const payload = this.urgent[i].payload; if (payload !== null) payload.close(); }
    for (let i = 0; i < this.control.length; i++) { const payload = this.control[i].payload; if (payload !== null) payload.close(); }
    for (let i = 0; i < this.syn.length; i++) { const payload = this.syn[i].payload; if (payload !== null) payload.close(); }
    this.urgent = [];
    this.control = [];
    this.syn = [];
  }

  private sendFrame(out: Bytes, frame: Http2EngineFrame): void {
    if (frame.failure !== 0) {
      // on_frame_not_send, then the stream a failed request (or promise) opened closes.
      const stream = this.find(frame.opens !== 0 ? frame.opens : frame.id);
      if (frame.id !== 0 && (stream === null || stream.closed)) return;
      this.host.onFrameError(frame.id, frame.type, h2eErrorCodeFromLib(frame.failure));
      if (frame.opens !== 0) {
        const opened = this.find(frame.opens);
        if (opened !== null) this.closeStream(opened, frame.type === H2E_HEADERS ? H2E_REFUSED_STREAM : H2E_INTERNAL_ERROR);
      }
      return;
    }
    const streamBound = frame.type === H2E_HEADERS || frame.type === H2E_CONTINUATION || frame.type === H2E_DATA || frame.type === H2E_PUSH_PROMISE;
    if (streamBound && frame.id !== 0) {
      const stream = this.find(frame.id);
      if (stream === null || stream.closed || stream.rstPending && frame.effect !== H2E_EFFECT_RST) {
        if (frame.payload !== null) frame.payload.close();
        return;
      }
    }
    this.serialize(out, frame.type, frame.flags, frame.id, frame.payload);
    if (frame.effect === H2E_EFFECT_END_STREAM) {
      const stream = this.find(frame.id);
      if (stream !== null && !stream.closed) {
        stream.localClosed = true;
        this.maybeClose(stream);
      }
    } else if (frame.effect === H2E_EFFECT_RST) {
      const stream = this.find(frame.id);
      if (stream !== null) this.closeStream(stream, frame.code);
    } else if (frame.effect === H2E_EFFECT_TERMINATE) {
      this.closedForWrite = true;
    } else if (frame.effect === H2E_EFFECT_WINDOW_UPDATE) {
      // session_after_frame_sent: another update may go now.
      if (frame.id === 0) {
        this.windowUpdateQueued = false;
        this.updateConsumed(null, 0);
      } else {
        const stream = this.find(frame.id);
        if (stream !== null && !stream.closed) {
          stream.windowUpdateQueued = false;
          if (!stream.remoteClosed) this.updateConsumed(stream, 0);
        }
      }
    }
  }

  /** Queued frames not yet taken, or data the windows let out (nghttp2_session_want_write). */
  hasPendingData(): boolean {
    if (this.magicPending || this.urgent.length > 0 || this.control.length > 0 || this.syn.length > 0) return true;
    for (let i = 0; i < this.streams.length; i++) {
      const stream = this.streams[i];
      if (stream.queueHead < stream.queue.length && stream.sendWindow > 0 && this.sendWindow > 0) return true;
    }
    return false;
  }

  outboundQueueSize(): number {
    return 1 + this.urgent.length + this.control.length + this.syn.length;
  }

  /** DATA frames of every stream, round-robin, within the connection's and each stream's window. */
  private produceData(out: Bytes): boolean {
    let any = false;
    let progressed = true;
    while (progressed && !this.closedForWrite) {
      progressed = false;
      for (let i = 0; i < this.streams.length; i++) {
        const stream = this.streams[i];
        if (stream.closed || stream.localClosed || stream.endQueued || stream.rstPending || !stream.hasDataProvider || stream.pendingOpen !== null) continue;
        const before = this.streams.length;
        if (this.sendOneData(stream, out)) { progressed = true; any = true; }
        if (this.streams.length < before) i -= before - this.streams.length;
        // A callback may have queued frames (trailers, RST): they go first.
        if (this.urgent.length > 0 || this.control.length > 0 || this.syn.length > 0) return true;
      }
    }
    return any;
  }

  /**
   * One DATA frame of the stream (or its END_STREAM); true when something was
   * framed. As Node's Provider::Stream::OnRead: empty writes are completed and
   * dropped, the frame carries every queued write up to the windows and 16384
   * bytes, and END_STREAM goes with the last data once the side is shut. Like
   * nghttp2, nothing (not even an empty END_STREAM) goes while a window is 0.
   */
  private sendOneData(stream: Http2EngineStream, out: Bytes): boolean {
    while (stream.queueHead < stream.queue.length && stream.queue[stream.queueHead].bytes.length - stream.queue[stream.queueHead].offset === 0) {
      const empty = stream.queue[stream.queueHead];
      empty.bytes.close();
      stream.queueHead++;
      this.host.onDataSent(stream.id, empty.token);
    }
    if (stream.queueHead === stream.queue.length && stream.queueHead > 0) { stream.queue = []; stream.queueHead = 0; }
    let available = 0;
    for (let i = stream.queueHead; i < stream.queue.length; i++) available += stream.queue[i].bytes.length - stream.queue[i].offset;
    if (available === 0) {
      if (!stream.shutdown) return false;
      if (stream.wantTrailers) {
        if (!stream.trailersAsked) {
          stream.trailersAsked = true;
          this.host.onWantTrailers(stream.id);
        }
        return false;
      }
    }
    let datamax = stream.sendWindow < this.sendWindow ? stream.sendWindow : this.sendWindow;
    if (datamax > this.remote.maxFrameSize) datamax = this.remote.maxFrameSize;
    if (datamax > H2E_PAYLOAD_MAX) datamax = H2E_PAYLOAD_MAX;
    if (datamax <= 0) return false;
    const count = available < datamax ? available : datamax;
    const ends = count === available && stream.shutdown && !stream.wantTrailers;
    const padlen = this.paddingStrategy === H2E_PADDING_NONE ? 0
      : this.selectPadding(count, count + H2E_MAX_PADLEN < datamax ? count + H2E_MAX_PADLEN : datamax) - count;
    const length = count + padlen;
    out.reserve(out.length + length + 9);
    out.push(Math.floor(length / 65536));
    out.push(Math.floor(length / 256) % 256);
    out.push(length % 256);
    out.push(H2E_DATA);
    out.push((ends ? H2E_FLAG_END_STREAM : 0) | (padlen > 0 ? H2E_FLAG_PADDED : 0));
    frameWrite32(out, stream.id);
    this.piece(out);
    if (padlen > 0) {
      out.push(padlen - 1);
      this.piece(out);
    }
    let left = count;
    while (left > 0) {
      const chunk = stream.queue[stream.queueHead];
      const rest = chunk.bytes.length - chunk.offset;
      const take = rest < left ? rest : left;
      out.append(chunk.bytes, chunk.offset, take);
      this.piece(out);
      chunk.offset += take;
      left -= take;
      if (chunk.offset >= chunk.bytes.length) {
        chunk.bytes.close();
        stream.queueHead++;
        this.host.onDataSent(stream.id, chunk.token);
      }
    }
    if (stream.queueHead === stream.queue.length) { stream.queue = []; stream.queueHead = 0; }
    for (let i = 1; i < padlen; i++) out.push(0);
    this.piece(out);
    stream.sendWindow -= length;
    this.sendWindow -= length;
    if (ends) {
      stream.endQueued = true;
      stream.localClosed = true;
      this.maybeClose(stream);
    } else if (count === available && stream.shutdown && stream.wantTrailers && !stream.trailersAsked) {
      // NGHTTP2_DATA_FLAG_NO_END_STREAM with the last data: the trailers are asked for now (OnTrailers).
      stream.trailersAsked = true;
      this.host.onWantTrailers(stream.id);
    }
    return true;
  }

  // --- submissions (nghttp2_submit_*) ---------------------------------------------------------

  /** The connection's first SETTINGS (and any later one): applied when acknowledged. */
  submitSettings(entries: number[], token: number): number {
    if (this.pendingLocal.length >= this.maxOutstandingSettings) return H2E_ERR_TOO_MANY_INFLIGHT_SETTINGS;
    const next = (this.pendingLocal.length > 0 ? this.pendingLocal[this.pendingLocal.length - 1] : this.local).copy();
    const payload = new Bytes(entries.length * 3 + 1);
    for (let i = 0; i + 1 < entries.length; i += 2) {
      next.set(entries[i], entries[i + 1]);
      payload.push(Math.floor(entries[i] / 256) % 256);
      payload.push(entries[i] % 256);
      frameWrite32(payload, entries[i + 1]);
    }
    this.pendingLocal.push(next);
    this.pendingLocalTokens.push(token);
    // A larger frame size is accepted at once (the peer may use it once it reads the SETTINGS).
    if (next.maxFrameSize > this.reader.maxFrame) this.reader.maxFrame = next.maxFrameSize;
    // nghttp2 queues SETTINGS (and PING) with the acknowledgements, in order.
    this.frame(this.urgent, H2E_SETTINGS, 0, 0, payload);
    return 0;
  }

  /** Opens a stream with a request (client) and returns its id, or an NGHTTP2_ERR_* code. */
  submitRequest(flat: string[], never: boolean[], endStream: boolean, wantTrailers: boolean, weightParam: number,
    parent: number = 0, exclusive: boolean = false): number {
    if (this.server) return H2E_ERR_PROTO;
    if (this.goawayReceived || this.goawaySent && this.closedForWrite) return H2E_ERR_INVALID_STREAM_STATE;
    if (this.nextStreamId > H2E_MAX_STREAM_ID) return H2E_ERR_STREAM_ID_NOT_AVAILABLE;
    // nghttp2_priority_spec_normalize_weight: 1..256.
    const weight = weightParam < 1 ? 1 : weightParam > 256 ? 256 : weightParam;
    const id = this.nextStreamId;
    this.nextStreamId += 2;
    const stream = new Http2EngineStream(id, this.remote.initialWindowSize, this.local.initialWindowSize);
    stream.weight = weight;
    stream.wantTrailers = wantTrailers;
    for (let i = 0; i + 1 < flat.length; i += 2) {
      if (flat[i] === ":method") { stream.method = flat[i + 1]; break; }
    }
    stream.hasDataProvider = !endStream;
    this.streams.push(stream);
    const block = this.encode(flat, never);
    stream.pendingOpen = block;
    stream.pendingOpenFlags = H2E_FLAG_END_HEADERS | (endStream ? H2E_FLAG_END_STREAM : 0);
    if (parent !== 0 || weight !== 16 || exclusive) {
      // Not the default priority: HEADERS carries it (PRIORITY flag).
      const priority = new Bytes(5);
      frameWrite32(priority, (exclusive ? 2147483648 : 0) + parent);
      priority.push(weight - 1);
      stream.pendingOpenPriority = priority;
      stream.pendingOpenFlags |= H2E_FLAG_PRIORITY;
    }
    this.openWaiting();
    return id;
  }

  /** Sends the opening HEADERS of the streams waiting for a slot, in order. */
  private openWaiting(): void {
    for (let i = 0; i < this.streams.length; i++) {
      const stream = this.streams[i];
      if (stream.pendingOpen === null) continue;
      if (this.outgoingStreams >= this.remote.maxConcurrentStreams) return;
      const block = stream.pendingOpen;
      stream.pendingOpen = null;
      this.outgoingStreams++;
      stream.counted = 2;
      stream.state = H2E_STATE_OPEN;
      const ends = (stream.pendingOpenFlags & H2E_FLAG_END_STREAM) !== 0;
      if (ends) stream.endQueued = true;
      const priority = stream.pendingOpenPriority;
      stream.pendingOpenPriority = null;
      this.headerFrames(this.syn, H2E_HEADERS, stream.pendingOpenFlags, stream.id, priority, block, ends ? H2E_EFFECT_END_STREAM : H2E_EFFECT_NONE, stream.id);
    }
  }

  /** A response's (or push response's) HEADERS; with a data provider unless `endStream`. */
  submitResponse(id: number, flat: string[], never: boolean[], endStream: boolean, wantTrailers: boolean): number {
    const stream = this.find(id);
    if (stream === null || stream.closed || stream.rstPending) return H2E_ERR_STREAM_CLOSED;
    if (stream.localClosed || stream.endQueued) return H2E_ERR_STREAM_CLOSED;
    stream.wantTrailers = wantTrailers;
    stream.hasDataProvider = !endStream;
    const opens = stream.state === H2E_STATE_RESERVED_LOCAL;
    if (opens) {
      this.outgoingStreams++;
      stream.counted = 2;
      stream.state = H2E_STATE_HALF_CLOSED_REMOTE;
    }
    if (endStream) stream.endQueued = true;
    this.headerFrames(opens ? this.syn : this.control, H2E_HEADERS, H2E_FLAG_END_HEADERS | (endStream ? H2E_FLAG_END_STREAM : 0), id, null, this.encode(flat, never),
      endStream ? H2E_EFFECT_END_STREAM : H2E_EFFECT_NONE);
    return 0;
  }

  /** Informational (1xx) HEADERS. */
  submitInfo(id: number, flat: string[], never: boolean[]): number {
    const stream = this.find(id);
    if (stream === null || stream.closed || stream.localClosed || stream.endQueued || stream.rstPending) return H2E_ERR_STREAM_CLOSED;
    this.headerFrames(this.control, H2E_HEADERS, H2E_FLAG_END_HEADERS, id, null, this.encode(flat, never));
    return 0;
  }

  /** Trailers: HEADERS with END_STREAM after the data (queued after it, sent once the data is out). */
  submitTrailers(id: number, flat: string[], never: boolean[]): number {
    const stream = this.find(id);
    if (stream === null || stream.closed || stream.localClosed || stream.endQueued || stream.rstPending) return H2E_ERR_STREAM_CLOSED;
    stream.wantTrailers = false;
    stream.endQueued = true;
    if (flat.length === 0) {
      // No trailers: an empty DATA ends the stream (as nghttp2 does for an empty list).
      this.frame(this.control, H2E_DATA, H2E_FLAG_END_STREAM, id, null, H2E_EFFECT_END_STREAM);
    } else {
      this.headerFrames(this.control, H2E_HEADERS, H2E_FLAG_END_HEADERS | H2E_FLAG_END_STREAM, id, null, this.encode(flat, never), H2E_EFFECT_END_STREAM);
    }
    return 0;
  }

  /** PUSH_PROMISE on `id`: the promised stream's id, or an NGHTTP2_ERR_* code. */
  submitPushPromise(id: number, flat: string[], never: boolean[], endStream: boolean): number {
    if (!this.server) return H2E_ERR_PROTO;
    const stream = this.find(id);
    if (stream === null || stream.closed) return H2E_ERR_STREAM_CLOSED;
    if (this.remote.enablePush === 0) return H2E_ERR_PUSH_DISABLED;
    if (this.nextStreamId > H2E_MAX_STREAM_ID) return H2E_ERR_STREAM_ID_NOT_AVAILABLE;
    const promised = this.nextStreamId;
    this.nextStreamId += 2;
    const pushed = new Http2EngineStream(promised, this.remote.initialWindowSize, this.local.initialWindowSize);
    pushed.state = H2E_STATE_RESERVED_LOCAL;
    pushed.pushed = true;
    pushed.remoteClosed = true;
    this.streams.push(pushed);
    const prefix = new Bytes(4);
    frameWrite32(prefix, promised);
    this.headerFrames(this.control, H2E_PUSH_PROMISE, H2E_FLAG_END_HEADERS, id, prefix, this.encode(flat, never), H2E_EFFECT_NONE, promised);
    if (endStream) pushed.hasDataProvider = false;
    return promised;
  }

  /** Queues `bytes` (owned by the engine from now on) on the stream's data. */
  write(id: number, bytes: Bytes, token: number): number {
    const stream = this.find(id);
    if (stream === null || stream.closed || stream.localClosed || stream.endQueued || stream.rstPending) { bytes.close(); return H2E_ERR_STREAM_CLOSED; }
    stream.queue.push(new Http2EngineChunk(bytes, token));
    stream.hasDataProvider = true;
    this.schedule();
    return 0;
  }

  /** The writable side ends: END_STREAM after the queued data (or trailers first). */
  shutdownStream(id: number): void {
    const stream = this.find(id);
    if (stream === null || stream.closed || stream.localClosed || stream.endQueued) return;
    stream.shutdown = true;
    stream.hasDataProvider = true;
    this.schedule();
  }

  /** Bytes queued on the stream and not yet sent. */
  queued(id: number): number {
    const stream = this.find(id);
    return stream === null ? 0 : stream.queuedBytes();
  }

  /** RST_STREAM: the stream closes with `code` once the frame is sent (nghttp2's on_stream_close). */
  submitRstStream(id: number, code: number): void {
    if (id === 0) return;
    const stream = this.find(id);
    if (stream !== null) {
      if (stream.closed || stream.rstPending) return;
      if (stream.pendingOpen !== null) {
        // Never opened on the wire: nothing to reset.
        this.closeStream(stream, code);
        return;
      }
      stream.rstPending = true;
    }
    // nghttp2 still sends RST_STREAM for a stream it does not know (idle or closed).
    const payload = new Bytes(4);
    frameWrite32(payload, code);
    this.frame(this.control, H2E_RST_STREAM, 0, id, payload, H2E_EFFECT_RST, code);
  }

  submitPriority(id: number, parent: number, weight: number, exclusive: boolean): void {
    const payload = new Bytes(5);
    frameWrite32(payload, (exclusive ? 2147483648 : 0) + parent);
    payload.push(weight - 1 < 0 ? 0 : weight - 1 > 255 ? 255 : weight - 1);
    this.frame(this.control, H2E_PRIORITY, 0, id, payload);
    const stream = this.find(id);
    if (stream !== null) stream.weight = weight;
  }

  /** PING with an 8-byte payload; the host's token comes back with the ACK. */
  submitPing(payload: string, token: number): boolean {
    if (this.pings.length >= this.maxOutstandingPings) return false;
    const bytes = new Bytes(8);
    for (let i = 0; i < 8; i++) bytes.push(i < payload.byteLength ? payload.byteAt(i) : 0);
    this.pings.push(new Http2EnginePending(token, payload));
    this.frame(this.urgent, H2E_PING, 0, 0, bytes);
    return true;
  }

  submitGoaway(code: number, lastStreamId: number, opaque: string): void {
    const payload = new Bytes(8 + opaque.byteLength);
    frameWrite32(payload, lastStreamId);
    frameWrite32(payload, code);
    for (let i = 0; i < opaque.byteLength; i++) payload.push(opaque.byteAt(i));
    this.frame(this.control, H2E_GOAWAY, 0, 0, payload);
    this.goawaySent = true;
    if (lastStreamId < this.goawayLastStreamId) this.goawayLastStreamId = lastStreamId;
  }

  /** nghttp2_session_terminate_session: GOAWAY with the code, then nothing more. */
  terminate(code: number): void {
    if (this.closedForWrite || this.terminateQueued) return;
    const payload = new Bytes(8);
    frameWrite32(payload, this.lastPeerStreamId);
    frameWrite32(payload, code);
    this.goawaySent = true;
    if (this.lastPeerStreamId < this.goawayLastStreamId) this.goawayLastStreamId = this.lastPeerStreamId;
    this.frame(this.control, H2E_GOAWAY, 0, 0, payload, H2E_EFFECT_TERMINATE);
    this.terminateQueued = true;
  }

  submitWindowUpdate(id: number, increment: number): void {
    if (increment <= 0) return;
    const payload = new Bytes(4);
    frameWrite32(payload, increment);
    this.frame(this.control, H2E_WINDOW_UPDATE, 0, id, payload, H2E_EFFECT_WINDOW_UPDATE);
  }

  /**
   * nghttp2_session_set_local_window_size on the connection (nghttp2_adjust_local_window_size).
   * Shrinking never tells the peer anything: `recvWindow` (local_window_size) drops, `effectiveRecv`
   * (recv_window_size) goes by the same negative delta and `recvReduction` remembers it, so the window the
   * peer still sees (`recvWindow - effectiveRecv`) is unchanged. Growing first spends received-but-unacked
   * bytes, then the reduction, and only the remainder travels in a WINDOW_UPDATE.
   */
  setLocalWindowSize(size: number): void {
    const delta = size - this.recvWindow;
    if (delta === 0) return;
    if (delta < 0) {
      this.recvWindow = size;
      this.effectiveRecv += delta;
      this.recvReduction -= delta;
      return;
    }
    const unacked = this.effectiveRecv > 0 ? this.effectiveRecv : 0;
    if (unacked - delta >= 0) {
      this.effectiveRecv = unacked - delta;
      return;
    }
    const increment = delta - unacked;
    const compensated = this.recvReduction < increment ? this.recvReduction : increment;
    this.recvWindow += increment;
    this.recvReduction -= compensated;
    this.effectiveRecv = this.effectiveRecv < 0 ? this.effectiveRecv + compensated : compensated;
    this.windowUpdateQueued = true;
    this.submitWindowUpdate(0, increment);
  }

  submitAltsvc(id: number, origin: string, value: string): void {
    const payload = new Bytes(2 + origin.byteLength + value.byteLength);
    payload.push(Math.floor(origin.byteLength / 256) % 256);
    payload.push(origin.byteLength % 256);
    for (let i = 0; i < origin.byteLength; i++) payload.push(origin.byteAt(i));
    for (let i = 0; i < value.byteLength; i++) payload.push(value.byteAt(i));
    this.frame(this.control, H2E_ALTSVC, 0, id, payload);
  }

  submitOrigin(origins: string[]): void {
    let size = 1;
    for (let i = 0; i < origins.length; i++) size += 2 + origins[i].byteLength;
    const payload = new Bytes(size);
    for (let i = 0; i < origins.length; i++) {
      payload.push(Math.floor(origins[i].byteLength / 256) % 256);
      payload.push(origins[i].byteLength % 256);
      for (let j = 0; j < origins[i].byteLength; j++) payload.push(origins[i].byteAt(j));
    }
    this.frame(this.control, H2E_ORIGIN, 0, 0, payload);
  }

  /**
   * session_update_consumed_size (nghttp2 with NO_AUTO_WINDOW_UPDATE, as Node
   * sets it): consumed bytes come back to the peer in a WINDOW_UPDATE once
   * half a window is consumed; while one is queued and not sent, they wait —
   * the peer may not have used the window again yet.
   */
  private updateConsumed(stream: Http2EngineStream | null, delta: number): void {
    if (this.terminated) return;
    if (stream === null) {
      this.recvUnacked += delta;
      if (this.windowUpdateQueued) return;
      const size = this.recvUnacked < this.effectiveRecv ? this.recvUnacked : this.effectiveRecv;
      if (size > 0 && size >= this.recvWindow / 2) {
        this.windowUpdateQueued = true;
        this.submitWindowUpdate(0, size);
        this.effectiveRecv -= size;
        this.recvUnacked -= size;
      }
      return;
    }
    stream.recvUnacked += delta;
    if (stream.windowUpdateQueued) return;
    const size = stream.recvUnacked < stream.recvUsed ? stream.recvUnacked : stream.recvUsed;
    if (size > 0 && size >= stream.recvWindow / 2) {
      stream.windowUpdateQueued = true;
      this.submitWindowUpdate(stream.id, size);
      stream.recvUsed -= size;
      stream.recvUnacked -= size;
    }
  }

  /** nghttp2_session_consume_stream: the application read `count` bytes of the stream. */
  consume(id: number, count: number): void {
    if (count <= 0) return;
    const stream = this.find(id);
    if (stream === null || stream.closed || stream.remoteClosed) return;
    this.updateConsumed(stream, count);
  }

  close(): void {
    for (let i = 0; i < this.streams.length; i++) {
      const stream = this.streams[i];
      for (let j = stream.queueHead; j < stream.queue.length; j++) stream.queue[j].bytes.close();
      stream.queue = [];
      if (stream.pendingOpen !== null) { stream.pendingOpen.close(); stream.pendingOpen = null; }
    if (stream.pendingOpenPriority !== null) { stream.pendingOpenPriority.close(); stream.pendingOpenPriority = null; }
    }
    this.reader.close();
    this.decoder.close();
    this.dropQueued();
    if (this.continuationBlock !== null) { this.continuationBlock.close(); this.continuationBlock = null; }
    this.terminated = true;
    this.closedForWrite = true;
  }

  // --- input --------------------------------------------------------------------------------

  /** A connection error: the library code to the host, GOAWAY with the RFC code, nothing more read. */
  private connectionError(id: number, type: number, libraryCode: number, code: number): void {
    if (this.terminated) return;
    this.host.onInvalidFrame(id, type, libraryCode);
    this.terminated = true;
    this.terminate(code);
  }

  /** A stream error: RST_STREAM with the code (and the library code to the host). */
  private streamError(id: number, type: number, libraryCode: number, code: number): void {
    this.host.onInvalidFrame(id, type, libraryCode);
    this.submitRstStream(id, code);
  }

  /**
   * Reads bytes of the connection. Returns 0, or a fatal NGHTTP2_ERR_* code
   * (bad client magic, flooding): the host then ends the session.
   */
  receive(bytes: Bytes): number {
    if (this.terminated) return 0;
    let start = 0;
    if (this.prefaceNeeded) {
      while (start < bytes.length && this.prefaceSeen < PREFACE.byteLength) {
        if (bytes.at(start) !== PREFACE.byteAt(this.prefaceSeen)) {
          this.terminated = true;
          return H2E_ERR_BAD_CLIENT_MAGIC;
        }
        start++;
        this.prefaceSeen++;
      }
      if (this.prefaceSeen < PREFACE.byteLength) return 0;
      this.prefaceNeeded = false;
    }
    if (start < bytes.length) {
      if (start === 0) this.reader.feed(bytes);
      else {
        const rest = new Bytes(bytes.length - start);
        rest.append(bytes, start);
        this.reader.feed(rest);
        rest.close();
      }
    }
    if (!this.firstFrameSeen && this.reader.pending() >= 9) {
      // nghttp2 reads the first frame's type before its length: no SETTINGS is SETTINGS_EXPECTED.
      const type = this.reader.input.at(this.reader.position + 3);
      const flags = this.reader.input.at(this.reader.position + 4);
      if (type !== H2E_SETTINGS || (flags & H2E_FLAG_ACK) !== 0) {
        this.firstFrameSeen = true;
        this.host.onInvalidFrame(0, type, H2E_ERR_SETTINGS_EXPECTED);
        this.terminated = true;
        this.terminate(H2E_PROTOCOL_ERROR);
        return 0;
      }
    }
    while (!this.terminated) {
      let frame: Frame | null = null;
      try {
        frame = this.reader.next();
      } catch (error) {
        this.connectionError(0, 0, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR);
        return 0;
      }
      if (frame === null) break;
      try {
        this.process(frame);
      } finally {
        frame.close();
      }
    }
    return 0;
  }

  private process(frame: Frame): void {
    if (!this.firstFrameSeen) {
      this.firstFrameSeen = true;
      if (frame.type !== H2E_SETTINGS || (frame.flags & H2E_FLAG_ACK) !== 0) {
        // nghttp2's error callback with SETTINGS_EXPECTED, then GOAWAY.
        this.host.onInvalidFrame(0, frame.type, H2E_ERR_SETTINGS_EXPECTED);
        this.terminated = true;
        this.terminate(H2E_PROTOCOL_ERROR);
        return;
      }
    }
    if (this.continuationStream !== 0 && frame.type !== H2E_CONTINUATION) {
      this.connectionError(frame.stream, frame.type, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
      return;
    }
    switch (frame.type) {
      case H2E_DATA: this.onDataFrame(frame); break;
      case H2E_HEADERS: this.onHeadersFrame(frame); break;
      case H2E_PRIORITY: this.onPriorityFrame(frame); break;
      case H2E_RST_STREAM: this.onRstFrame(frame); break;
      case H2E_SETTINGS: this.onSettingsFrame(frame); break;
      case H2E_PUSH_PROMISE: this.onPushPromiseFrame(frame); break;
      case H2E_PING: this.onPingFrame(frame); break;
      case H2E_GOAWAY: this.onGoawayFrame(frame); break;
      case H2E_WINDOW_UPDATE: this.onWindowUpdateFrame(frame); break;
      case H2E_CONTINUATION: this.onContinuationFrame(frame); break;
      case H2E_ALTSVC: this.onAltsvcFrame(frame); break;
      case H2E_ORIGIN: this.onOriginFrame(frame); break;
      default: break; // Unknown types are ignored (RFC 9113 §4.1).
    }
  }

  /** The payload without padding: [start, end) or null after a padding error. */
  private unpad(frame: Frame, extra: number): number[] | null {
    let start = 0;
    let end = frame.payload.length;
    if ((frame.flags & H2E_FLAG_PADDED) !== 0) {
      if (end < 1) { this.connectionError(frame.stream, frame.type, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return null; }
      const padding = frame.payload.at(0);
      start = 1;
      if (padding + extra > end - 1) { this.connectionError(frame.stream, frame.type, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return null; }
      end -= padding;
    }
    return [start, end];
  }

  private onDataFrame(frame: Frame): void {
    const id = frame.stream;
    if (id === 0) { this.connectionError(id, H2E_DATA, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    const length = frame.payload.length;
    // Flow control counts the whole payload, padding included
    // (adjust_recv_window_size); past the connection's window nghttp2
    // terminates the session, past a stream's it resets the stream.
    if (this.effectiveRecv + length > this.recvWindow) {
      this.terminated = true;
      this.terminate(H2E_FLOW_CONTROL_ERROR);
      return;
    }
    this.effectiveRecv += length;
    // Node consumes the connection's share of every DATA at once (OnDataChunkReceived).
    this.updateConsumed(null, length);
    const stream = this.find(id);
    if (stream === null) {
      if (this.isIdle(id)) { this.connectionError(id, H2E_DATA, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
      return;
    }
    if (stream.remoteClosed || stream.state === H2E_STATE_RESERVED_LOCAL || stream.blocks === 0 && this.server) {
      this.streamError(id, H2E_DATA, H2E_ERR_STREAM_CLOSED, H2E_STREAM_CLOSED);
      return;
    }
    if (stream.recvUsed + length > stream.recvWindow) {
      this.submitRstStream(id, H2E_FLOW_CONTROL_ERROR);
      return;
    }
    stream.recvUsed += length;
    const range = this.unpad(frame, 0);
    if (range === null) return;
    const count = range[1] - range[0];
    // Padding is consumed at once.
    if (length - count > 0) this.updateConsumed(stream, length - count);
    stream.received += count;
    if (stream.contentLength >= 0 && stream.received > stream.contentLength) {
      // nghttp2_http_on_data_chunk: RST_STREAM at once, no invalid-frame callback.
      this.submitRstStream(id, H2E_PROTOCOL_ERROR);
      return;
    }
    if (count > 0) this.host.onData(id, frame.payload, range[0], count);
    if ((frame.flags & H2E_FLAG_END_STREAM) !== 0 && !stream.closed) {
      if (stream.contentLength >= 0 && stream.received !== stream.contentLength) {
        this.submitRstStream(id, H2E_PROTOCOL_ERROR);
        return;
      }
      this.host.onStreamEnd(id);
      this.remoteEnd(stream);
    }
  }

  private remoteEnd(stream: Http2EngineStream): void {
    if (stream.closed) return;
    if (stream.expectFinal || stream.contentLength >= 0 && stream.received !== stream.contentLength) {
      this.submitRstStream(stream.id, H2E_PROTOCOL_ERROR);
      return;
    }
    stream.remoteClosed = true;
    this.maybeClose(stream);
  }

  /** A stream id the connection has not used yet. */
  private isIdle(id: number): boolean {
    if (this.peerInitiated(id)) return id > this.lastPeerStreamId;
    return id >= this.nextStreamId;
  }

  private onHeadersFrame(frame: Frame): void {
    const id = frame.stream;
    if (id === 0) { this.connectionError(id, H2E_HEADERS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    const range = this.unpad(frame, (frame.flags & H2E_FLAG_PRIORITY) !== 0 ? 5 : 0);
    if (range === null) return;
    let start = range[0];
    let weight = -1;
    if ((frame.flags & H2E_FLAG_PRIORITY) !== 0) {
      if (range[1] - start < 5) { this.connectionError(id, H2E_HEADERS, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
      const dependency = frameRead32(frame.payload, start) % 2147483648;
      if (dependency === id) { this.streamError(id, H2E_HEADERS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
      weight = frame.payload.at(start + 4) + 1;
      start += 5;
    }
    const block = new Bytes(range[1] - start + 1);
    if (range[1] > start) block.append(frame.payload, start, range[1] - start);
    if ((frame.flags & H2E_FLAG_END_HEADERS) === 0) {
      this.continuationStream = id;
      this.continuationType = H2E_HEADERS;
      this.continuationFlags = frame.flags;
      this.continuationBlock = block;
      this.continuationWeight = weight;
      this.continuations = 0;
      return;
    }
    this.headerBlock(id, frame.flags, block, weight);
  }

  private onContinuationFrame(frame: Frame): void {
    if (this.continuationStream === 0 || frame.stream !== this.continuationStream || this.continuationBlock === null) {
      this.connectionError(frame.stream, H2E_CONTINUATION, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
      return;
    }
    this.continuations++;
    if (this.continuations > 8) {
      // nghttp2 bounds CONTINUATION floods (NGHTTP2_ERR_TOO_MANY_CONTINUATIONS is fatal).
      this.connectionError(frame.stream, H2E_CONTINUATION, -905, H2E_ENHANCE_YOUR_CALM);
      return;
    }
    this.continuationBlock.append(frame.payload);
    if ((frame.flags & H2E_FLAG_END_HEADERS) === 0) return;
    const block = this.continuationBlock;
    const id = this.continuationStream;
    const type = this.continuationType;
    this.continuationBlock = null;
    this.continuationStream = 0;
    if (type === H2E_PUSH_PROMISE) this.promiseBlock(id, this.continuationPromised, block);
    else this.headerBlock(id, this.continuationFlags, block, this.continuationWeight);
  }

  /** Decodes a block, keeping the HPACK context in step even when the stream is gone. */
  private decodeBlock(id: number, type: number, block: Bytes): Header[] | null {
    this.decoder.maxHeaderBytes = this.local.maxHeaderListSize < 65536 ? this.local.maxHeaderListSize : 65536;
    this.decoder.maxHeaders = this.maxHeaderListPairs;
    try {
      return this.decoder.decode(block);
    } catch (error) {
      this.connectionError(id, type, H2E_ERR_HEADER_COMP, H2E_COMPRESSION_ERROR);
      return null;
    } finally {
      block.close();
    }
  }

  /** A complete header block of a stream; `weight` is the HEADERS' priority weight (-1: none). */
  private headerBlock(id: number, flags: number, block: Bytes, weight: number): void {
    const decoded = this.decodeBlock(id, H2E_HEADERS, block);
    if (decoded === null) return;
    let headers: Header[] = decoded;
    const exceeded = this.decoder.exceeded;
    const never = this.decoder.neverIndexed;
    let stream = this.find(id);
    const endStream = (flags & H2E_FLAG_END_STREAM) !== 0;
    let category = H2E_HCAT_HEADERS;
    if (stream === null) {
      if (!this.peerInitiated(id) || !this.server) {
        if (this.isIdle(id) || this.peerInitiated(id)) { this.connectionError(id, H2E_HEADERS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
        // A stream we closed: ignored (its headers already decoded).
        return;
      }
      if (id <= this.lastPeerStreamId) {
        // A closed stream of the peer reused: STREAM_CLOSED (connection error).
        this.connectionError(id, H2E_HEADERS, H2E_ERR_STREAM_CLOSED, H2E_STREAM_CLOSED);
        return;
      }
      this.lastPeerStreamId = id;
      if (this.goawaySent && id > this.goawayLastStreamId) return;
      // Past the acknowledged limit: a connection error; past the one just sent
      // (not yet acknowledged): the stream is refused (nghttp2's
      // pending_local_max_concurrent_stream).
      if (this.incomingStreams >= this.local.maxConcurrentStreams) {
        this.connectionError(id, H2E_HEADERS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
        return;
      }
      const pendingMax = this.pendingLocal.length > 0 ? this.pendingLocal[this.pendingLocal.length - 1].maxConcurrentStreams : this.local.maxConcurrentStreams;
      if (this.incomingStreams >= pendingMax) {
        this.host.onInvalidFrame(id, H2E_HEADERS, H2E_ERR_REFUSED_STREAM);
        this.submitRstStream(id, H2E_REFUSED_STREAM);
        return;
      }
      stream = new Http2EngineStream(id, this.remote.initialWindowSize, this.local.initialWindowSize);
      stream.state = H2E_STATE_OPEN;
      if (weight > 0) stream.weight = weight;
      this.streams.push(stream);
      this.incomingStreams++;
      stream.counted = 1;
      category = H2E_HCAT_REQUEST;
    } else if (stream.remoteClosed) {
      this.streamError(id, H2E_HEADERS, H2E_ERR_STREAM_CLOSED, H2E_STREAM_CLOSED);
      return;
    } else if (!this.server && stream.blocks === 0 || stream.informational) {
      category = stream.pushed ? H2E_HCAT_PUSH_RESPONSE : H2E_HCAT_RESPONSE;
    } else if (this.server && stream.blocks > 0 && !endStream) {
      // Trailers must end the stream.
      this.streamError(id, H2E_HEADERS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
      return;
    }
    if (exceeded) {
      // Node's AddHeader refuses the list: ENHANCE_YOUR_CALM.
      this.submitRstStream(id, H2E_ENHANCE_YOUR_CALM);
      return;
    }
    const kept: Header[] = [];
    if (!this.checkHeaders(stream, category, headers, kept)) {
      this.streamError(id, H2E_HEADERS, H2E_ERR_HTTP_HEADER, H2E_PROTOCOL_ERROR);
      return;
    }
    headers = kept;
    // nghttp2_http_on_remote_end_stream runs before the frame reaches the
    // application: a bad END_STREAM resets a stream it never sees.
    if (endStream && (stream.expectFinal || stream.contentLength >= 0 && stream.received !== stream.contentLength)) {
      this.submitRstStream(id, H2E_PROTOCOL_ERROR);
      return;
    }
    stream.blocks++;
    stream.informational = false;
    if (category === H2E_HCAT_RESPONSE || category === H2E_HCAT_PUSH_RESPONSE) {
      for (let i = 0; i < headers.length; i++) {
        if (headers[i].name === ":status") {
          const status = headers[i].value;
          stream.informational = status.byteLength === 3 && status.byteAt(0) === 49;
          break;
        }
      }
    }
    const flat: string[] = [];
    for (let i = 0; i < headers.length; i++) {
      flat.push(headers[i].name);
      flat.push(headers[i].value);
    }
    this.host.onHeaders(id, category, flags, flat, never);
    if (endStream) this.remoteEnd(stream);
  }

  /**
   * nghttp2_http_on_header for each field, then the end-of-list checks
   * (nghttp2_http_on_request_headers / on_response_headers). False: a stream
   * error (an invalid pseudo-header, an uppercase name, an HTTP/1 connection
   * header...). A regular field with an invalid name or value is dropped, as
   * nghttp2 does; the fields kept go to `kept`.
   */
  private checkHeaders(stream: Http2EngineStream, category: number, headers: Header[], kept: Header[]): boolean {
    const request = category === H2E_HCAT_REQUEST;
    const trailer = category === H2E_HCAT_HEADERS && stream.blocks > 0 && !stream.informational;
    let pseudoDisallowed = false;
    let seen = "";
    let method = "";
    let path = "";
    let hasPath = false;
    let scheme = "";
    let hasScheme = false;
    let hasAuthority = false;
    let hasHost = false;
    let hasProtocol = false;
    let status = -1;
    for (let i = 0; i < headers.length; i++) {
      const name = headers[i].name;
      const value = headers[i].value;
      const pseudo = name.byteLength > 0 && name.byteAt(0) === 58;
      if (!h2eValidName(name)) {
        if (pseudo) return false;
        for (let j = 0; j < name.byteLength; j++) {
          const code = name.byteAt(j);
          if (code >= 65 && code <= 90) return false;
        }
        pseudoDisallowed = true;
        continue;
      }
      let valid: boolean;
      if (name === ":method") valid = h2eToken(value);
      else if (name === ":path") valid = h2ePath(value);
      else if (name === ":authority" || name === "host") valid = this.server ? h2eAuthority(value) : h2eValue(value);
      else if (name === ":scheme") valid = h2eScheme(value);
      else valid = h2eValue(value);
      if (!valid) {
        if (pseudo) return false;
        pseudoDisallowed = true;
        continue;
      }
      if (pseudo) {
        if (pseudoDisallowed || trailer) return false;
        if (seen.byteIndexOf("|" + name + "|") >= 0) return false;
        seen = seen + "|" + name + "|";
        if (request) {
          if (name === ":method") method = value;
          else if (name === ":path") { path = value; hasPath = true; }
          else if (name === ":scheme") { scheme = value; hasScheme = true; }
          else if (name === ":authority") hasAuthority = true;
          else if (name === ":protocol") hasProtocol = true;
          else return false;
        } else if (category === H2E_HCAT_HEADERS && !stream.informational) {
          return false;
        } else {
          if (name !== ":status") return false;
          if (value.byteLength !== 3) return false;
          let code = 0;
          for (let j = 0; j < 3; j++) {
            const digit = value.byteAt(j) - 48;
            if (digit < 0 || digit > 9) return false;
            code = code * 10 + digit;
          }
          if (code === 101) return false;
          status = code;
        }
      } else {
        pseudoDisallowed = true;
        if (name === "connection" || name === "keep-alive" || name === "proxy-connection" || name === "transfer-encoding" || name === "upgrade") return false;
        if (name === "te" && value.toLowerCase() !== "trailers") return false;
        if (name === "host") hasHost = true;
        if (name === "content-length" && !trailer) {
          if (!request) {
            // http_response_on_header: 204 may say 0 (dropped), 1xx none, a 2xx to CONNECT is dropped.
            if (status === 204) {
              if (stream.contentLength !== -1 || value !== "0") return false;
              stream.contentLength = 0;
              continue;
            }
            if (status >= 100 && status < 200) return false;
            if (status >= 200 && status < 300 && stream.method === "CONNECT") continue;
          }
          if (stream.contentLength !== -1) return false;
          if (value.byteLength === 0) return false;
          let length = 0;
          for (let j = 0; j < value.byteLength; j++) {
            const digit = value.byteAt(j) - 48;
            if (digit < 0 || digit > 9) return false;
            length = length * 10 + digit;
          }
          stream.contentLength = length;
        }
      }
      kept.push(headers[i]);
    }
    if (trailer) return true;
    if (request) {
      const connectProtocol = this.local.enableConnectProtocol !== 0;
      if (method === "CONNECT" && !(connectProtocol && hasProtocol)) {
        if (hasPath || hasScheme || !hasAuthority) return false;
        stream.contentLength = -1;
      } else {
        if (method.byteLength === 0 || !hasPath || !hasScheme || !hasAuthority && !hasHost) return false;
        if (hasProtocol && (method !== "CONNECT" || !hasAuthority)) return false;
        // check_path: an http(s) request's path is absolute, or `*` for OPTIONS.
        if ((scheme === "http" || scheme === "https") && path.byteAt(0) !== 47 && !(method === "OPTIONS" && path === "*")) return false;
      }
      return true;
    }
    if (category === H2E_HCAT_HEADERS && !stream.informational) return true;
    if (status < 0) return false;
    // nghttp2_http_on_response_headers.
    if (status < 200) {
      stream.expectFinal = true;
      stream.contentLength = -1;
      return true;
    }
    stream.expectFinal = false;
    if (stream.method === "HEAD" || status === 304 || status === 204) stream.contentLength = 0;
    else if (stream.method === "CONNECT") stream.contentLength = -1;
    return true;
  }

  private onPriorityFrame(frame: Frame): void {
    if (frame.stream === 0) { this.connectionError(0, H2E_PRIORITY, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    if (frame.payload.length !== 5) { this.streamError(frame.stream, H2E_PRIORITY, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
    const word = frameRead32(frame.payload, 0);
    const exclusive = word >= 2147483648;
    const parent = word % 2147483648;
    const weight = frame.payload.at(4) + 1;
    if (parent === frame.stream) { this.streamError(frame.stream, H2E_PRIORITY, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    const stream = this.find(frame.stream);
    if (stream !== null) stream.weight = weight;
    this.host.onPriority(frame.stream, parent, weight, exclusive);
  }

  private onRstFrame(frame: Frame): void {
    const id = frame.stream;
    if (id === 0) { this.connectionError(0, H2E_RST_STREAM, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    if (frame.payload.length !== 4) { this.connectionError(id, H2E_RST_STREAM, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
    const stream = this.find(id);
    if (stream === null) {
      if (this.isIdle(id)) this.connectionError(id, H2E_RST_STREAM, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
      return;
    }
    this.closeStream(stream, frameRead32(frame.payload, 0));
  }

  private onSettingsFrame(frame: Frame): void {
    if (frame.stream !== 0) { this.connectionError(frame.stream, H2E_SETTINGS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    if ((frame.flags & H2E_FLAG_ACK) !== 0) {
      if (frame.payload.length !== 0) { this.connectionError(0, H2E_SETTINGS, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
      if (this.pendingLocal.length === 0) { this.connectionError(0, H2E_SETTINGS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
      const next = this.pendingLocal[0];
      const token = this.pendingLocalTokens[0];
      for (let i = 0; i < this.pendingLocal.length - 1; i++) {
        this.pendingLocal[i] = this.pendingLocal[i + 1];
        this.pendingLocalTokens[i] = this.pendingLocalTokens[i + 1];
      }
      this.pendingLocal.length = this.pendingLocal.length - 1;
      this.pendingLocalTokens.length = this.pendingLocalTokens.length - 1;
      const delta = next.initialWindowSize - this.local.initialWindowSize;
      if (delta !== 0) {
        for (let i = 0; i < this.streams.length; i++) this.streams[i].recvWindow += delta;
      }
      if (next.headerTableSize !== this.local.headerTableSize) this.decoder.tableLimit = next.headerTableSize;
      this.reader.maxFrame = next.maxFrameSize;
      this.local = next;
      this.host.onSettingsAck(token, true);
      return;
    }
    if (frame.payload.length % 6 !== 0) { this.connectionError(0, H2E_SETTINGS, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
    const count = frame.payload.length / 6;
    if (count > this.maxSettings) { this.connectionError(0, H2E_SETTINGS, H2E_ERR_TOO_MANY_SETTINGS, H2E_ENHANCE_YOUR_CALM); return; }
    const before = this.remote.initialWindowSize;
    for (let i = 0; i < count; i++) {
      const id = frame.payload.at(i * 6) * 256 + frame.payload.at(i * 6 + 1);
      const value = frameRead32(frame.payload, i * 6 + 2);
      if (id === 2 && value > 1 || id === 2 && value === 1 && this.server === false && false) {
        this.connectionError(0, H2E_SETTINGS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return;
      }
      if (id === 2 && !this.server && value !== 0) { this.connectionError(0, H2E_SETTINGS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
      if (id === 4 && value > H2E_MAX_WINDOW) { this.connectionError(0, H2E_SETTINGS, H2E_ERR_FLOW_CONTROL, H2E_FLOW_CONTROL_ERROR); return; }
      if (id === 5 && (value < 16384 || value > 16777215)) { this.connectionError(0, H2E_SETTINGS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
      if (id === 8 && value > 1 || id === 8 && value === 0 && this.remote.enableConnectProtocol === 1) {
        this.connectionError(0, H2E_SETTINGS, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return;
      }
      this.remote.set(id, value);
      // nghttp2_session_update_remote_settings: the deflater's table follows the peer's limit.
      if (id === 1) this.encoder.changeTableSize(value);
    }
    this.remoteSettingsReceived = true;
    const delta = this.remote.initialWindowSize - before;
    if (delta !== 0) {
      for (let i = 0; i < this.streams.length; i++) {
        const stream = this.streams[i];
        if (stream.sendWindow + delta > H2E_MAX_WINDOW) { this.connectionError(0, H2E_SETTINGS, H2E_ERR_FLOW_CONTROL, H2E_FLOW_CONTROL_ERROR); return; }
        stream.sendWindow += delta;
      }
    }
    this.frame(this.urgent, H2E_SETTINGS, H2E_FLAG_ACK, 0, null);
    this.host.onSettings();
    this.openWaiting();
  }

  private onPushPromiseFrame(frame: Frame): void {
    const id = frame.stream;
    if (this.server || id === 0 || this.local.enablePush === 0) {
      this.connectionError(id, H2E_PUSH_PROMISE, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
      return;
    }
    const range = this.unpad(frame, 4);
    if (range === null) return;
    if (range[1] - range[0] < 4) { this.connectionError(id, H2E_PUSH_PROMISE, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
    const promised = frameRead32(frame.payload, range[0]) % 2147483648;
    const block = new Bytes(range[1] - range[0]);
    if (range[1] - range[0] > 4) block.append(frame.payload, range[0] + 4, range[1] - range[0] - 4);
    if ((frame.flags & H2E_FLAG_END_HEADERS) === 0) {
      this.continuationStream = id;
      this.continuationType = H2E_PUSH_PROMISE;
      this.continuationFlags = frame.flags;
      this.continuationPromised = promised;
      this.continuationBlock = block;
      this.continuations = 0;
      return;
    }
    this.promiseBlock(id, promised, block);
  }

  private promiseBlock(id: number, promised: number, block: Bytes): void {
    const headers = this.decodeBlock(id, H2E_PUSH_PROMISE, block);
    if (headers === null) return;
    const associated = this.find(id);
    if (promised === 0 || promised % 2 !== 0 || promised <= this.lastPeerStreamId) {
      this.connectionError(id, H2E_PUSH_PROMISE, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
      return;
    }
    this.lastPeerStreamId = promised;
    if (associated === null || associated.closed) {
      this.submitRstStream(promised, H2E_CANCEL);
      return;
    }
    const stream = new Http2EngineStream(promised, this.remote.initialWindowSize, this.local.initialWindowSize);
    stream.state = H2E_STATE_RESERVED_REMOTE;
    stream.pushed = true;
    stream.localClosed = true;
    this.streams.push(stream);
    const flat: string[] = [];
    for (let i = 0; i < headers.length; i++) {
      flat.push(headers[i].name);
      flat.push(headers[i].value);
    }
    // nghttp2 reports the promise as the promised stream's request block.
    this.host.onHeaders(promised, H2E_HCAT_REQUEST, H2E_FLAG_END_HEADERS, flat, this.decoder.neverIndexed);
  }

  private onPingFrame(frame: Frame): void {
    if (frame.stream !== 0) { this.connectionError(frame.stream, H2E_PING, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    if (frame.payload.length !== 8) { this.connectionError(0, H2E_PING, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
    const payload = frame.payload.ascii(0, 8);
    if ((frame.flags & H2E_FLAG_ACK) !== 0) {
      if (this.pings.length === 0) {
        // An ACK nobody asked for.
        this.connectionError(0, H2E_PING, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
        return;
      }
      const pending = this.pings[0];
      for (let i = 0; i < this.pings.length - 1; i++) this.pings[i] = this.pings[i + 1];
      this.pings.length = this.pings.length - 1;
      this.host.onPingAck(pending.token, true, payload);
      return;
    }
    const ack = new Bytes(8);
    ack.append(frame.payload, 0, 8);
    this.frame(this.urgent, H2E_PING, H2E_FLAG_ACK, 0, ack);
    this.host.onPing(payload);
  }

  private onGoawayFrame(frame: Frame): void {
    if (frame.stream !== 0) { this.connectionError(frame.stream, H2E_GOAWAY, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    if (frame.payload.length < 8) { this.connectionError(0, H2E_GOAWAY, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
    const last = frameRead32(frame.payload, 0) % 2147483648;
    const code = frameRead32(frame.payload, 4);
    if (last > this.goawayReceivedLastStreamId) {
      this.connectionError(0, H2E_GOAWAY, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
      return;
    }
    this.goawayReceived = true;
    this.goawayReceivedLastStreamId = last;
    const opaque = frame.payload.length > 8 ? frame.payload.ascii(8, frame.payload.length) : "";
    this.host.onGoaway(code, last, opaque);
    // Our streams past `last` never reached the peer's application.
    for (let i = 0; i < this.streams.length; i++) {
      const stream = this.streams[i];
      if (!this.peerInitiated(stream.id) && stream.id > last) {
        this.closeStream(stream, H2E_REFUSED_STREAM);
        i--;
      }
    }
  }

  private onWindowUpdateFrame(frame: Frame): void {
    if (frame.payload.length !== 4) { this.connectionError(frame.stream, H2E_WINDOW_UPDATE, H2E_ERR_FRAME_SIZE_ERROR, H2E_FRAME_SIZE_ERROR); return; }
    const increment = frameRead32(frame.payload, 0) % 2147483648;
    if (frame.stream === 0) {
      if (increment === 0) { this.connectionError(0, H2E_WINDOW_UPDATE, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
      if (this.sendWindow + increment > H2E_MAX_WINDOW) { this.connectionError(0, H2E_WINDOW_UPDATE, H2E_ERR_FLOW_CONTROL, H2E_FLOW_CONTROL_ERROR); return; }
      this.sendWindow += increment;
      this.schedule();
      return;
    }
    const stream = this.find(frame.stream);
    if (stream === null) {
      if (this.isIdle(frame.stream)) this.connectionError(frame.stream, H2E_WINDOW_UPDATE, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR);
      return;
    }
    if (increment === 0) { this.streamError(frame.stream, H2E_WINDOW_UPDATE, H2E_ERR_PROTO, H2E_PROTOCOL_ERROR); return; }
    if (stream.sendWindow + increment > H2E_MAX_WINDOW) { this.streamError(frame.stream, H2E_WINDOW_UPDATE, H2E_ERR_FLOW_CONTROL, H2E_FLOW_CONTROL_ERROR); return; }
    stream.sendWindow += increment;
    this.schedule();
  }

  private onAltsvcFrame(frame: Frame): void {
    // RFC 7838 §4: only a client reads ALTSVC; a malformed one is ignored.
    if (this.server || frame.payload.length < 2) return;
    const originLength = frame.payload.at(0) * 256 + frame.payload.at(1);
    if (2 + originLength > frame.payload.length) return;
    if (frame.stream === 0 && originLength === 0 || frame.stream !== 0 && originLength !== 0) return;
    const origin = originLength > 0 ? frame.payload.ascii(2, 2 + originLength) : "";
    const value = frame.payload.ascii(2 + originLength, frame.payload.length);
    if (value.byteLength === 0) return;
    this.host.onAltSvc(frame.stream, origin, value);
  }

  private onOriginFrame(frame: Frame): void {
    // RFC 8336: only a client on stream 0 reads ORIGIN; a malformed one is ignored.
    if (this.server || frame.stream !== 0 || (frame.flags & 0xff) !== 0) return;
    const origins: string[] = [];
    let at = 0;
    while (at + 2 <= frame.payload.length) {
      const length = frame.payload.at(at) * 256 + frame.payload.at(at + 1);
      if (at + 2 + length > frame.payload.length) return;
      origins.push(frame.payload.ascii(at + 2, at + 2 + length));
      at += 2 + length;
    }
    if (at !== frame.payload.length) return;
    this.host.onOrigin(origins);
  }

  // --- state (nghttp2_session_get_*) --------------------------------------------------------

  effectiveLocalWindowSize(): number { return this.recvWindow; }
  effectiveRecvDataLength(): number { return this.effectiveRecv; }
  localWindowSize(): number { return this.recvWindow - this.effectiveRecv; }
  remoteWindowSize(): number { return this.sendWindow; }
  inflateTableSize(): number { return this.decoder.size; }
}
