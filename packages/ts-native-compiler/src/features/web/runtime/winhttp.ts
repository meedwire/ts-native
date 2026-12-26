/**
 * The threads that wait for WinHTTP on Windows: a request, and the two of a
 * WebSocket. winhttp-open.ts makes the handles on the program's thread. A wait
 * ends when the program closes the handle it waits for (word 0 of the box).
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  webBoxDrop, webBoxPost, webBoxPostRecord, webBoxWaitRoom, webRecordBytes, webRecordCut, webRecordNew,
  WEB_BOX_OWN, WEB_RAW_DATA, WEB_RAW_END, WEB_RAW_ERROR, WEB_RAW_HEAD, WEB_RAW_WRITTEN,
} from "./mailbox.ts";
import { webOutClear, webOutNext, webOwnSwap, webOwnTake, webThreadStart } from "./threads.ts";

"use raw";

const webWinC = foreign.lib("c");
const webWinMalloc = webWinC.fn<(size: usize) => ptr>("malloc");
const webWinFree = webWinC.fn<(address: ptr) => void>("free");
const webWinKernel = foreign.lib("kernel32");
const webWinError = webWinKernel.fn<() => u32>("GetLastError");
const webWinNarrow = webWinKernel.fn<(page: u32, flags: u32, from: ptr, count: i32, to: ptr, room: i32, other: ptr, used: ptr) => i32>("WideCharToMultiByte");
const webWinHttp = foreign.lib("winhttp");
const webWinSend = webWinHttp.fn<(request: ptr, headers: ptr, count: u32, body: ptr, length: u32, total: u32, context: usize) => i32>("WinHttpSendRequest");
const webWinReceive = webWinHttp.fn<(request: ptr, reserved: ptr) => i32>("WinHttpReceiveResponse");
const webWinHeaders = webWinHttp.fn<(request: ptr, what: u32, name: ptr, to: ptr, length: ptr, index: ptr) => i32>("WinHttpQueryHeaders");
const webWinReady = webWinHttp.fn<(request: ptr, bytes: ptr) => i32>("WinHttpQueryDataAvailable");
const webWinRead = webWinHttp.fn<(request: ptr, to: ptr, room: u32, read: ptr) => i32>("WinHttpReadData");
const webWinClose = webWinHttp.fn<(handle: ptr) => i32>("WinHttpCloseHandle");
const webWinUpgrade = webWinHttp.fn<(request: ptr, context: usize) => ptr>("WinHttpWebSocketCompleteUpgrade");
const webWinSocketSend = webWinHttp.fn<(socket: ptr, type: u32, bytes: ptr, length: u32) => u32>("WinHttpWebSocketSend");
const webWinSocketReceive = webWinHttp.fn<(socket: ptr, to: ptr, room: u32, read: ptr, type: ptr) => u32>("WinHttpWebSocketReceive");
const webWinSocketShut = webWinHttp.fn<(socket: ptr, status: u32, reason: ptr, length: u32) => u32>("WinHttpWebSocketShutdown");
const webWinSocketStatus = webWinHttp.fn<(socket: ptr, status: ptr, reason: ptr, room: u32, length: ptr) => u32>("WinHttpWebSocketQueryCloseStatus");

const WEB_WIN_STATUS = 0x20000013;
const WEB_WIN_RAW_HEADERS = 22;
const WEB_WIN_READ = 65536;
const WEB_WIN_CLOSE_FRAME = 4;
/** As aux of a record to send: this and the code are a close. */
const WEB_WIN_CLOSING = 0x10000;

function webWinFail(box: ptr, code: u32): void {
  webBoxPost(box, WEB_RAW_ERROR, code, 0, 0);
}

/** Turns the lines of an answer into name NUL value NUL, in place. The status line, the first, is left out. Returns the length. */
function webWinSplit(bytes: ptr, length: usize): usize {
  let from = 0;
  let to = 0;
  while (from < length && mem.readU8(bytes, from) !== 10) from = from + 1;
  from = from + 1;
  while (from < length) {
    const start = to;
    let named = 0;
    while (from < length && mem.readU8(bytes, from) !== 13) {
      const byte = mem.readU8(bytes, from);
      from = from + 1;
      if (named === 0 && byte === 58) {
        named = 1;
        mem.writeU8(bytes, to, 0);
        to = to + 1;
        while (from < length && mem.readU8(bytes, from) === 32) from = from + 1;
      } else {
        mem.writeU8(bytes, to, byte);
        to = to + 1;
      }
    }
    // Over the CR LF.
    from = from + 2;
    if (named !== 0) {
      mem.writeU8(bytes, to, 0);
      to = to + 1;
    } else {
      to = start;
    }
  }
  return to;
}

/** Posts the status and the headers of the answer. Returns the status, 0 when it failed. */
function webWinHead(box: ptr, request: ptr): u32 {
  const room = webWinMalloc(16);
  if (room === 0) return 0;
  mem.writeU32(room, 0, 0);
  mem.writeU32(room, 8, 4);
  let status = 0;
  if (webWinHeaders(request, WEB_WIN_STATUS, 0, room, room + 8, 0) !== 0) status = mem.readU32(room, 0);
  // The first question only tells the size, in bytes.
  mem.writeU32(room, 8, 0);
  webWinHeaders(request, WEB_WIN_RAW_HEADERS, 0, 0, room + 8, 0);
  const size = mem.readU32(room, 8);
  const wide = webWinMalloc(size + 2);
  let record = 0;
  if (status !== 0 && wide !== 0 && webWinHeaders(request, WEB_WIN_RAW_HEADERS, 0, wide, room + 8, 0) !== 0) {
    const count = mem.readU32(room, 8) >>> 1;
    const length = webWinNarrow(65001, 0, wide, count, 0, 0, 0, 0);
    record = webRecordNew(WEB_RAW_HEAD, status, length);
    if (record !== 0) {
      webWinNarrow(65001, 0, wide, count, webRecordBytes(record), length, 0, 0);
      webRecordCut(record, webWinSplit(webRecordBytes(record), length));
    }
  }
  if (record === 0) {
    webWinFail(box, webWinError());
    status = 0;
  } else {
    webBoxPostRecord(box, record);
  }
  webWinFree(wide);
  webWinFree(room);
  return status;
}

/** Sends the request (its body is word 2, with the length in word 3) and waits for the answer. Returns its status, 0 when it failed. */
function webWinAsk(box: ptr, request: ptr): u32 {
  const length = mem.readUsize(box, WEB_BOX_OWN + 24);
  if (webWinSend(request, 0, 0, mem.readUsize(box, WEB_BOX_OWN + 16), length, length, 0) === 0 || webWinReceive(request, 0) === 0) {
    webWinFail(box, webWinError());
    return 0;
  }
  return webWinHead(box, request);
}

/** Closes what the box still has: the handle of the request or the socket, that of the server, and the body. */
function webWinLeave(box: ptr): void {
  const handle = webOwnTake(box, 0);
  if (handle !== 0) webWinClose(handle);
  const server = webOwnTake(box, 8);
  if (server !== 0) webWinClose(server);
  webWinFree(webOwnTake(box, 16));
}

function webWinBody(box: ptr, request: ptr): void {
  const read = webWinMalloc(8);
  if (read === 0) return;
  let more = 1;
  while (more !== 0) {
    // A read waits until it fills its room, so it only asks for what is already here: a server may take its time.
    mem.writeU32(read, 0, 0);
    const waited = webWinReady(request, read);
    const ready = mem.readU32(read, 0);
    const room = ready < WEB_WIN_READ ? ready : WEB_WIN_READ;
    const record = webRecordNew(WEB_RAW_DATA, 0, room);
    mem.writeU32(read, 0, 0);
    if (record === 0) {
      webWinFail(box, 8);
      more = 0;
    } else if (waited === 0 || webWinRead(request, webRecordBytes(record), room, read) === 0) {
      webWinFail(box, webWinError());
      webWinFree(record);
      more = 0;
    } else {
      const length = mem.readU32(read, 0);
      if (length === 0) {
        webWinFree(record);
        webBoxPost(box, WEB_RAW_END, 0, 0, 0);
        more = 0;
      } else {
        webRecordCut(record, length);
        if (webBoxPostRecord(box, record) !== 0 && webBoxWaitRoom(box) !== 0) more = 0;
      }
    }
  }
  webWinFree(read);
}

function ntsc_web_win_http(box: ptr): usize {
  const request = mem.readUsize(box, WEB_BOX_OWN);
  if (request !== 0 && webWinAsk(box, request) !== 0) webWinBody(box, request);
  webWinLeave(box);
  webBoxDrop(box);
  return 0;
}
abi.c(ntsc_web_win_http);

// ---- a WebSocket -----------------------------------------------------------------

/** Posts the parts of the messages (aux: WinHTTP's kind of buffer) and then the server's close (END, aux: its code). */
function webWinListen(box: ptr, socket: ptr): void {
  const told = webWinMalloc(16);
  if (told === 0) return;
  let more = 1;
  while (more !== 0) {
    const record = webRecordNew(WEB_RAW_DATA, 0, WEB_WIN_READ);
    if (record === 0) {
      webWinFail(box, 8);
      break;
    }
    mem.writeU32(told, 0, 0);
    mem.writeU32(told, 8, 0);
    const failed = webWinSocketReceive(socket, webRecordBytes(record), WEB_WIN_READ, told, told + 8);
    const type = mem.readU32(told, 8);
    if (failed !== 0) {
      webWinFail(box, failed);
      webWinFree(record);
      more = 0;
    } else if (type === WEB_WIN_CLOSE_FRAME) {
      mem.writeU32(told, 0, 0);
      mem.writeU32(told, 8, 0);
      webWinSocketStatus(socket, told, webRecordBytes(record), 123, told + 8);
      webBoxPost(box, WEB_RAW_END, mem.readU32(told, 0) & 0xffff, webRecordBytes(record), mem.readU32(told, 8));
      webWinFree(record);
      more = 0;
    } else {
      mem.writeU32(record, 12, type);
      webRecordCut(record, mem.readU32(told, 0));
      if (webBoxPostRecord(box, record) !== 0 && webBoxWaitRoom(box) !== 0) more = 0;
    }
  }
  webWinFree(told);
}

/** Sends what the program leaves. */
function ntsc_web_win_socket_out(box: ptr): usize {
  const socket = mem.readUsize(box, WEB_BOX_OWN);
  let record = socket === 0 ? 0 : webOutNext(box);
  while (record !== 0) {
    const aux = mem.readU32(record, 12);
    const length = mem.readUsize(record, 16);
    const bytes = length === 0 ? 0 : webRecordBytes(record);
    const failed = aux >= WEB_WIN_CLOSING
      ? webWinSocketShut(socket, aux & 0xffff, bytes, length)
      : webWinSocketSend(socket, aux, bytes, length);
    webWinFree(record);
    if (failed !== 0) {
      webWinFail(box, failed);
      record = 0;
    } else {
      webBoxPost(box, WEB_RAW_WRITTEN, 0, 0, 0);
      record = webOutNext(box);
    }
  }
  webOutClear(box);
  webBoxDrop(box);
  return 0;
}
abi.c(ntsc_web_win_socket_out);

/** Connects (WRITTEN with aux 1 says so), starts the thread that sends, and listens. The handle stays open for that thread until the program closes the box. */
function ntsc_web_win_socket(box: ptr): usize {
  const request = mem.readUsize(box, WEB_BOX_OWN);
  if (request !== 0 && webWinAsk(box, request) === 101) {
    const socket = webWinUpgrade(request, 0);
    if (socket === 0) {
      webWinFail(box, webWinError());
    } else if (webOwnSwap(box, 0, socket) === 0) {
      // The program gave up meanwhile, and closed the request.
      webWinClose(socket);
    } else {
      webWinClose(request);
      if (webThreadStart(foreign.addressOf(ntsc_web_win_socket_out), box) === 0) {
        webWinFail(box, 8);
      } else {
        webBoxPost(box, WEB_RAW_WRITTEN, 1, 0, 0);
        webWinListen(box, socket);
      }
    }
  }
  const server = webOwnTake(box, 8);
  if (server !== 0) webWinClose(server);
  webBoxDrop(box);
  return 0;
}
abi.c(ntsc_web_win_socket);

// ---- for the program's thread --------------------------------------------------

/** The box has the handles and the body (of malloc) from here on. Returns 0 when there is no thread. */
function ntsc_web_win_start(box: ptr, socket: u32, request: ptr, server: ptr, body: ptr, length: usize): u32 {
  mem.writeUsize(box, WEB_BOX_OWN, request);
  mem.writeUsize(box, WEB_BOX_OWN + 8, server);
  if (length > 0) {
    const copy = webWinMalloc(length);
    if (copy === 0) {
      webWinLeave(box);
      return 0;
    }
    mem.copy(copy, body, length);
    mem.writeUsize(box, WEB_BOX_OWN + 16, copy);
    mem.writeUsize(box, WEB_BOX_OWN + 24, length);
  }
  const code = socket !== 0 ? foreign.addressOf(ntsc_web_win_socket) : foreign.addressOf(ntsc_web_win_http);
  if (webThreadStart(code, box) !== 0) return 1;
  webWinLeave(box);
  return 0;
}
abi.c(ntsc_web_win_start);

/** Ends whatever waits for the network. */
function ntsc_web_win_stop(box: ptr): void {
  const handle = webOwnTake(box, 0);
  if (handle !== 0) webWinClose(handle);
}
abi.c(ntsc_web_win_stop);
