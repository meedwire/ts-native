/**
 * What NSURLSession calls on its own thread, on machine words: it makes no
 * value of the program, which would race the collector.
 */
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  webBoxDrop, webBoxFull, webBoxLock, webBoxPost, webBoxPostRecord, webBoxUnlock, webRecordBytes, webRecordNew, WEB_BOX_CLOSED, WEB_BOX_PAUSED,
  WEB_RAW_DATA, WEB_RAW_END, WEB_RAW_ERROR, WEB_RAW_HEAD,
} from "./mailbox.ts";

"use raw";

const webDelegateC = foreign.lib("c");
const webStrlen = webDelegateC.fn<(text: ptr) => usize>("strlen");

// The addresses that the program's thread looked up before the first request, in the order of transport.macos.ts.
const WEB_APPLE_SEND = 0;
const WEB_APPLE_GET_BOX = 8;
const WEB_APPLE_SET_BOX = 16;
const WEB_APPLE_STATUS = 24;
const WEB_APPLE_HEADERS = 32;
const WEB_APPLE_KEYS = 40;
const WEB_APPLE_COUNT = 48;
const WEB_APPLE_AT = 56;
const WEB_APPLE_FOR_KEY = 64;
const WEB_APPLE_UTF8 = 72;
const WEB_APPLE_LENGTH = 80;
const WEB_APPLE_GET_BYTES = 88;
const WEB_APPLE_SUSPEND = 96;
const WEB_APPLE_CODE = 104;
const WEB_APPLE_SAYS = 112;

const webSend0 = foreign.indirect<(self: ptr, what: ptr) => ptr>();
const webSendInt = foreign.indirect<(self: ptr, what: ptr) => isize>();
const webSend1 = foreign.indirect<(self: ptr, what: ptr, a: ptr) => ptr>();
const webSend2 = foreign.indirect<(self: ptr, what: ptr, a: ptr, b: usize) => ptr>();
const webGetBox = foreign.indirect<(object: ptr, key: ptr) => ptr>();
const webSetBox = foreign.indirect<(object: ptr, key: ptr, value: ptr, policy: usize) => void>();
const webBlock1 = foreign.indirect<(block: ptr, a: isize) => void>();

let webAppleTable = 0;

function ntsc_web_apple_table(table: ptr): void {
  webAppleTable = table;
}
abi.c(ntsc_web_apple_table);

function webApple0(self: ptr, what: usize): ptr {
  return webSend0(mem.readUsize(webAppleTable, WEB_APPLE_SEND), self, mem.readUsize(webAppleTable, what));
}

function webApple1(self: ptr, what: usize, a: ptr): ptr {
  return webSend1(mem.readUsize(webAppleTable, WEB_APPLE_SEND), self, mem.readUsize(webAppleTable, what), a);
}

/** The box of a task, kept on the task itself under the table's address. */
function webAppleBox(task: ptr): ptr {
  return webGetBox(mem.readUsize(webAppleTable, WEB_APPLE_GET_BOX), task, webAppleTable);
}

/** The redirect rules are the program's (Fetch's http-redirect fetch): the 3xx itself is the answer. */
function ntsc_web_apple_redirect(_self: ptr, _what: ptr, _session: ptr, _task: ptr, _response: ptr, _request: ptr, block: ptr): void {
  webBlock1(mem.readUsize(block, 16), block, 0);
}
abi.c(ntsc_web_apple_redirect);

function webAppleText(text: ptr, to: ptr, at: usize): usize {
  const from = webApple0(text, WEB_APPLE_UTF8);
  const length = from === 0 ? 0 : webStrlen(from);
  if (to !== 0) {
    if (length > 0) mem.copy(to + at, from, length);
    mem.writeU8(to, at + length, 0);
  }
  return at + length + 1;
}

function webAppleHeaders(headers: ptr, keys: ptr, count: usize, to: ptr): usize {
  let at = 0;
  let index = 0;
  while (index < count) {
    const key = webApple1(keys, WEB_APPLE_AT, index);
    at = webAppleText(key, to, at);
    at = webAppleText(webApple1(headers, WEB_APPLE_FOR_KEY, key), to, at);
    index = index + 1;
  }
  return at;
}

function ntsc_web_apple_response(_self: ptr, _what: ptr, _session: ptr, task: ptr, response: ptr, block: ptr): void {
  const box = webAppleBox(task);
  if (box !== 0) {
    const headers = webApple0(response, WEB_APPLE_HEADERS);
    const keys = webApple0(headers, WEB_APPLE_KEYS);
    const count = webApple0(keys, WEB_APPLE_COUNT);
    const status = webSendInt(mem.readUsize(webAppleTable, WEB_APPLE_SEND), response, mem.readUsize(webAppleTable, WEB_APPLE_STATUS));
    const record = webRecordNew(WEB_RAW_HEAD, status, webAppleHeaders(headers, keys, count, 0));
    if (record !== 0) webAppleHeaders(headers, keys, count, webRecordBytes(record));
    webBoxPostRecord(box, record);
  }
  // NSURLSessionResponseAllow
  webBlock1(mem.readUsize(block, 16), block, 1);
}
abi.c(ntsc_web_apple_response);

function ntsc_web_apple_data(_self: ptr, _what: ptr, _session: ptr, task: ptr, data: ptr): void {
  const box = webAppleBox(task);
  if (box === 0) return;
  const length = webApple0(data, WEB_APPLE_LENGTH);
  if (length === 0) return;
  const record = webRecordNew(WEB_RAW_DATA, 0, length);
  if (record !== 0) {
    webSend2(mem.readUsize(webAppleTable, WEB_APPLE_SEND), data, mem.readUsize(webAppleTable, WEB_APPLE_GET_BYTES), webRecordBytes(record), length);
  }
  if (webBoxPostRecord(box, record) === 0) return;
  // Suspended under the lock: the program resumes only a task it sees paused, after this.
  webBoxLock(box);
  if (webBoxFull(box) !== 0 && mem.readU32(box, WEB_BOX_PAUSED) === 0 && mem.readU32(box, WEB_BOX_CLOSED) === 0) {
    webApple0(task, WEB_APPLE_SUSPEND);
    mem.writeU32(box, WEB_BOX_PAUSED, 1);
  }
  webBoxUnlock(box);
}
abi.c(ntsc_web_apple_data);

function ntsc_web_apple_done(_self: ptr, _what: ptr, _session: ptr, task: ptr, error: ptr): void {
  const box = webAppleBox(task);
  if (box === 0) return;
  if (error === 0) {
    webBoxPost(box, WEB_RAW_END, 0, 0, 0);
  } else {
    const code: i32 = webSendInt(mem.readUsize(webAppleTable, WEB_APPLE_SEND), error, mem.readUsize(webAppleTable, WEB_APPLE_CODE));
    const says = webApple0(webApple0(error, WEB_APPLE_SAYS), WEB_APPLE_UTF8);
    webBoxPost(box, WEB_RAW_ERROR, code, says, says === 0 ? 0 : webStrlen(says));
  }
  webSetBox(mem.readUsize(webAppleTable, WEB_APPLE_SET_BOX), task, webAppleTable, 0, 0);
  webBoxDrop(box);
}
abi.c(ntsc_web_apple_done);
