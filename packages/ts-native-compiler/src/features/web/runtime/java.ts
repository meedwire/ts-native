/**
 * The Java side of Android for the network, on machine words: calls through
 * JNI that any thread may make, and the threads that wait for the network
 * (HttpURLConnection and Socket block, and Android refuses them on the thread
 * of the interface).
 *
 * The program's thread looks up classes and methods and makes the objects; a
 * thread here only uses them, and tells the box what comes.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  webBoxDrop, webBoxLock, webBoxPost, webBoxPostRecord, webBoxUnlock, webBoxWaitRoom, webRecordBytes, webRecordNew,
  WEB_BOX_CLOSED, WEB_BOX_OWN, WEB_RAW_DATA, WEB_RAW_END, WEB_RAW_ERROR, WEB_RAW_HEAD, WEB_RAW_WRITTEN,
} from "./mailbox.ts";
import { jniReady, jniThreadEnd, jniThreadEnv } from "../../jni/runtime/vm.ts";
import { webOutClear, webOutNext, webOwnSwap, webOwnTake, webThreadStart } from "./threads.ts";

"use raw";

const webJavaC = foreign.lib("c");
const webJavaMalloc = webJavaC.fn<(size: usize) => ptr>("malloc");
const webJavaRealloc = webJavaC.fn<(address: ptr, size: usize) => ptr>("realloc");
const webJavaFree = webJavaC.fn<(address: ptr) => void>("free");
const webJavaStrlen = webJavaC.fn<(text: ptr) => usize>("strlen");

// JNIEnv is, as COM's objects, a pointer to a table of functions.
const webJni = foreign.table("vtable", { receiver: 0 });
const webEnvFindClass = webJni.fn<(env: ptr, name: ptr) => ptr>(6);
const webEnvThrown = webJni.fn<(env: ptr) => ptr>(15);
const webEnvClear = webJni.fn<(env: ptr) => void>(17);
const webEnvPush = webJni.fn<(env: ptr, count: i32) => i32>(19);
const webEnvPop = webJni.fn<(env: ptr, result: ptr) => ptr>(20);
const webEnvGlobal = webJni.fn<(env: ptr, object: ptr) => ptr>(21);
const webEnvDropGlobal = webJni.fn<(env: ptr, object: ptr) => void>(22);
const webEnvDropLocal = webJni.fn<(env: ptr, object: ptr) => void>(23);
const webEnvLocal = webJni.fn<(env: ptr, object: ptr) => ptr>(25);
const webEnvNew = webJni.fn<(env: ptr, type: ptr, method: ptr, values: ptr) => ptr>(30);
const webEnvMethod = webJni.fn<(env: ptr, type: ptr, name: ptr, signature: ptr) => ptr>(33);
const webEnvCallObject = webJni.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => ptr>(36);
const webEnvCallInt = webJni.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => i32>(51);
const webEnvCallVoid = webJni.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => void>(63);
const webEnvStaticMethod = webJni.fn<(env: ptr, type: ptr, name: ptr, signature: ptr) => ptr>(113);
const webEnvCallStatic = webJni.fn<(env: ptr, type: ptr, method: ptr, values: ptr) => ptr>(116);
const webEnvText = webJni.fn<(env: ptr, bytes: ptr) => ptr>(167);
const webEnvTextBytes = webJni.fn<(env: ptr, text: ptr, copied: ptr) => ptr>(169);
const webEnvTextFree = webJni.fn<(env: ptr, text: ptr, bytes: ptr) => void>(170);
const webEnvArray = webJni.fn<(env: ptr, length: i32) => ptr>(176);
const webEnvRead = webJni.fn<(env: ptr, array: ptr, start: i32, length: i32, to: ptr) => void>(200);
const webEnvWrite = webJni.fn<(env: ptr, array: ptr, start: i32, length: i32, from: ptr) => void>(208);
const webEnvFailed = webJni.fn<(env: ptr) => i32>(228);

// The kinds of call.
const WEB_CALL_VOID = 0;
const WEB_CALL_OBJECT = 1;
const WEB_CALL_INT = 2;
const WEB_CALL_NEW = 3;
const WEB_CALL_STATIC = 4;

// The methods that the program's thread looked up, in the order of java-names.ts.
const WEB_JAVA_TO_STRING = 0;
const WEB_JAVA_OUTPUT = 8;
const WEB_JAVA_STATUS = 16;
const WEB_JAVA_FIELD_KEY = 24;
const WEB_JAVA_FIELD = 32;
const WEB_JAVA_INPUT = 40;
const WEB_JAVA_ERRORS = 48;
const WEB_JAVA_DISCONNECT = 56;
const WEB_JAVA_READ = 64;
const WEB_JAVA_READ_CLOSE = 72;
const WEB_JAVA_WRITE = 80;
const WEB_JAVA_WRITE_CLOSE = 88;
const WEB_JAVA_CANCEL_THREAD = 96;
const WEB_JAVA_SOCKET_CONNECT = 104;
const WEB_JAVA_SOCKET_INPUT = 112;
const WEB_JAVA_SOCKET_OUTPUT = 120;
const WEB_JAVA_SOCKET_CLOSE = 128;
const WEB_JAVA_ADDRESS_TYPE = 136;
const WEB_JAVA_ADDRESS_NEW = 144;
const WEB_JAVA_TLS_NEW = 152;
const WEB_JAVA_TLS_PARAMETERS = 160;
const WEB_JAVA_TLS_SET_PARAMETERS = 168;
const WEB_JAVA_TLS_CHECK_NAME = 176;
const WEB_JAVA_TLS_SHAKE = 184;

let webJavaTable = 0;
/** The last call of the program's thread threw. */
let webJavaThrew = 0;

function webJavaCall(env: ptr, kind: u32, object: ptr, method: ptr, a: usize, b: usize, c: usize, d: usize): usize {
  const values = webJavaMalloc(32);
  if (values === 0) return 0;
  mem.writeUsize(values, 0, a);
  mem.writeUsize(values, 8, b);
  mem.writeUsize(values, 16, c);
  mem.writeUsize(values, 24, d);
  let result = 0;
  if (kind === WEB_CALL_VOID) webEnvCallVoid(env, object, method, values);
  else if (kind === WEB_CALL_OBJECT) result = webEnvCallObject(env, object, method, values);
  else if (kind === WEB_CALL_INT) result = webEnvCallInt(env, object, method, values);
  else if (kind === WEB_CALL_NEW) result = webEnvNew(env, object, method, values);
  else result = webEnvCallStatic(env, object, method, values);
  webJavaFree(values);
  return result;
}

function webJavaAsk(env: ptr, kind: u32, object: ptr, what: usize, a: usize): usize {
  return webJavaCall(env, kind, object, mem.readUsize(webJavaTable, what), a, 0, 0, 0);
}

/** Posts what was thrown, and forgets it. Returns 1 when something was. */
function webJavaFailed(env: ptr, box: ptr): u32 {
  if ((webEnvFailed(env) & 255) === 0) return 0;
  const thrown = webEnvThrown(env);
  webEnvClear(env);
  const text = webJavaAsk(env, WEB_CALL_OBJECT, thrown, WEB_JAVA_TO_STRING, 0);
  if ((webEnvFailed(env) & 255) !== 0) webEnvClear(env);
  const bytes = text === 0 ? 0 : webEnvTextBytes(env, text, 0);
  webBoxPost(box, WEB_RAW_ERROR, 0, bytes, bytes === 0 ? 0 : webJavaStrlen(bytes));
  if (bytes !== 0) webEnvTextFree(env, text, bytes);
  webEnvDropLocal(env, text);
  webEnvDropLocal(env, thrown);
  return 1;
}

function webJavaClosed(box: ptr): u32 {
  return mem.readU32(box, WEB_BOX_CLOSED);
}

/** Posts the bytes of an InputStream until its end, at the pace of the program. Returns 1 when it came to the end. */
function webJavaPump(env: ptr, box: ptr, stream: ptr): u32 {
  const array = webEnvArray(env, 65536);
  if (webJavaFailed(env, box) !== 0) return 0;
  while (webJavaClosed(box) === 0) {
    // The end is -1, which in a word without sign is more than any length.
    const length = webJavaAsk(env, WEB_CALL_INT, stream, WEB_JAVA_READ, array) & 0xffffffff;
    if (webJavaFailed(env, box) !== 0) return 0;
    if (length > 65536) return 1;
    const record = webRecordNew(WEB_RAW_DATA, 0, length);
    if (record === 0) return 0;
    webEnvRead(env, array, 0, length, webRecordBytes(record));
    if (webBoxPostRecord(box, record) !== 0) webBoxWaitRoom(box);
  }
  return 0;
}

/** Adds the text and its NUL to a buffer of malloc. Returns the buffer, which may have moved; 0 when there is no memory. */
function webJavaAdd(env: ptr, buffer: ptr, at: usize, text: ptr): ptr {
  const bytes = webEnvTextBytes(env, text, 0);
  const length = bytes === 0 ? 0 : webJavaStrlen(bytes);
  const larger = webJavaRealloc(buffer, at + length + 1);
  if (larger !== 0) {
    if (length > 0) mem.copy(larger + at, bytes, length);
    mem.writeU8(larger, at + length, 0);
  }
  if (bytes !== 0) webEnvTextFree(env, text, bytes);
  return larger;
}

/** The status and the headers of the answer: name NUL value NUL. */
function webJavaHead(env: ptr, box: ptr, connection: ptr, status: i32): void {
  let buffer = webJavaMalloc(1);
  let at = 0;
  let index = 0;
  while (buffer !== 0) {
    const field = webJavaAsk(env, WEB_CALL_OBJECT, connection, WEB_JAVA_FIELD, index);
    if (field === 0) break;
    const name = webJavaAsk(env, WEB_CALL_OBJECT, connection, WEB_JAVA_FIELD_KEY, index);
    // The status line has no name.
    if (name !== 0) {
      const start = at;
      buffer = webJavaAdd(env, buffer, at, name);
      if (buffer !== 0) {
        at = at + webJavaStrlen(buffer + at) + 1;
        // "X-An(droid-...)": notes of the system's client, that no server sent.
        const own = mem.readU32(buffer, start) === 0x6e412d58 ? 1 : 0;
        if (own !== 0) {
          at = start;
        } else {
          buffer = webJavaAdd(env, buffer, at, field);
          if (buffer !== 0) at = at + webJavaStrlen(buffer + at) + 1;
        }
      }
      webEnvDropLocal(env, name);
    }
    webEnvDropLocal(env, field);
    index = index + 1;
  }
  if (buffer !== 0) {
    webBoxPost(box, WEB_RAW_HEAD, status, buffer, at);
    webJavaFree(buffer);
  }
}

/** A reference of this thread's to the object of a word of the box, or 0. */
function webJavaOwn(env: ptr, box: ptr, word: usize): ptr {
  webBoxLock(box);
  const object = mem.readUsize(box, WEB_BOX_OWN + word);
  const local = object === 0 ? 0 : webEnvLocal(env, object);
  webBoxUnlock(box);
  return local;
}

function webJavaForget(env: ptr, box: ptr, word: usize): void {
  const object = webOwnTake(box, word);
  if (object !== 0) webEnvDropGlobal(env, object);
}

// ---- a request: word 0 is the HttpURLConnection, word 8 the bytes of the body ---

function webJavaExchange(env: ptr, box: ptr): u32 {
  const connection = webJavaOwn(env, box, 0);
  const body = webJavaOwn(env, box, 8);
  if (connection === 0) return 0;
  if (body !== 0) {
    const output = webJavaAsk(env, WEB_CALL_OBJECT, connection, WEB_JAVA_OUTPUT, 0);
    if (webJavaFailed(env, box) !== 0) return 0;
    webJavaCall(env, WEB_CALL_VOID, output, mem.readUsize(webJavaTable, WEB_JAVA_WRITE), body, 0, mem.readUsize(box, WEB_BOX_OWN + 16), 0);
    if (webJavaFailed(env, box) !== 0) return 0;
    webJavaAsk(env, WEB_CALL_VOID, output, WEB_JAVA_WRITE_CLOSE, 0);
    if (webJavaFailed(env, box) !== 0) return 0;
  }
  const status = webJavaAsk(env, WEB_CALL_INT, connection, WEB_JAVA_STATUS, 0) & 0xffffffff;
  if (webJavaFailed(env, box) !== 0) return 0;
  // -1: what came is not HTTP.
  if (status > 999) {
    webBoxPost(box, WEB_RAW_ERROR, 0, 0, 0);
    return 0;
  }
  webJavaHead(env, box, connection, status);
  const stream = webJavaAsk(env, WEB_CALL_OBJECT, connection, status >= 400 ? WEB_JAVA_ERRORS : WEB_JAVA_INPUT, 0);
  if (webJavaFailed(env, box) !== 0) return 0;
  // An error with no body has no stream.
  if (stream === 0) return 1;
  const whole = webJavaPump(env, box, stream);
  webJavaAsk(env, WEB_CALL_VOID, stream, WEB_JAVA_READ_CLOSE, 0);
  if ((webEnvFailed(env) & 255) !== 0) webEnvClear(env);
  return whole;
}

function ntsc_web_java_http(box: ptr): usize {
  const env = jniThreadEnv();
  if (env !== 0) {
    webEnvPush(env, 32);
    const whole = webJavaExchange(env, box);
    webJavaForget(env, box, 0);
    webJavaForget(env, box, 8);
    if (whole !== 0) webBoxPost(box, WEB_RAW_END, 0, 0, 0);
    webEnvPop(env, 0);
    jniThreadEnd();
  }
  webBoxDrop(box);
  return 0;
}
abi.c(ntsc_web_java_http);

/** Ends a request that is being waited for. It closes a connection, which Android refuses on the thread of the interface. */
function ntsc_web_java_cancelling(box: ptr): usize {
  const env = jniThreadEnv();
  if (env !== 0) {
    webEnvPush(env, 8);
    const connection = webJavaOwn(env, box, 0);
    if (connection !== 0) webJavaAsk(env, WEB_CALL_VOID, connection, WEB_JAVA_DISCONNECT, 0);
    if ((webEnvFailed(env) & 255) !== 0) webEnvClear(env);
    webEnvPop(env, 0);
    jniThreadEnd();
  }
  webBoxDrop(box);
  return 0;
}
abi.c(ntsc_web_java_cancelling);

function ntsc_web_java_start(code: ptr, box: ptr): u32 {
  return webThreadStart(code, box);
}
abi.c(ntsc_web_java_start);

function ntsc_web_java_cancel(box: ptr): void {
  if (mem.readUsize(box, WEB_BOX_OWN) !== 0) webThreadStart(mem.readUsize(webJavaTable, WEB_JAVA_CANCEL_THREAD), box);
}
abi.c(ntsc_web_java_cancel);

// ---- a wire: word 0 is its Socket, 8 the host, 16 the port, 24 the factory of TLS (0: plain),
// ---- 32 the name of the check of the certificate's name

function webJavaConnect(env: ptr, box: ptr): ptr {
  const plain = webJavaOwn(env, box, 0);
  const host = webJavaOwn(env, box, 8);
  const port = mem.readUsize(box, WEB_BOX_OWN + 16);
  // It looks the name up, so it is made here and not by the program.
  const address = webJavaCall(env, WEB_CALL_NEW, mem.readUsize(webJavaTable, WEB_JAVA_ADDRESS_TYPE), mem.readUsize(webJavaTable, WEB_JAVA_ADDRESS_NEW), host, port, 0, 0);
  if (webJavaFailed(env, box) !== 0) return 0;
  webJavaAsk(env, WEB_CALL_VOID, plain, WEB_JAVA_SOCKET_CONNECT, address);
  if (webJavaFailed(env, box) !== 0) return 0;
  const factory = webJavaOwn(env, box, 24);
  if (factory === 0) return plain;
  const secure = webJavaCall(env, WEB_CALL_OBJECT, factory, mem.readUsize(webJavaTable, WEB_JAVA_TLS_NEW), plain, host, port, 1);
  if (webJavaFailed(env, box) !== 0) return 0;
  // The chain is checked by default; that the certificate is of this host, only when asked.
  const parameters = webJavaAsk(env, WEB_CALL_OBJECT, secure, WEB_JAVA_TLS_PARAMETERS, 0);
  if (webJavaFailed(env, box) !== 0) return 0;
  webJavaAsk(env, WEB_CALL_VOID, parameters, WEB_JAVA_TLS_CHECK_NAME, webJavaOwn(env, box, 32));
  if (webJavaFailed(env, box) !== 0) return 0;
  webJavaAsk(env, WEB_CALL_VOID, secure, WEB_JAVA_TLS_SET_PARAMETERS, parameters);
  if (webJavaFailed(env, box) !== 0) return 0;
  webJavaAsk(env, WEB_CALL_VOID, secure, WEB_JAVA_TLS_SHAKE, 0);
  if (webJavaFailed(env, box) !== 0) return 0;
  const kept = webEnvGlobal(env, secure);
  const before = webOwnSwap(box, 0, kept);
  if (before === 0) {
    // The program closed it meanwhile.
    webEnvDropGlobal(env, kept);
    return 0;
  }
  webEnvDropGlobal(env, before);
  return secure;
}

/** Connects and reads. */
function ntsc_web_java_wire(box: ptr): usize {
  const env = jniThreadEnv();
  if (env !== 0) {
    webEnvPush(env, 32);
    const socket = webJavaConnect(env, box);
    if (socket !== 0) {
      const stream = webJavaAsk(env, WEB_CALL_OBJECT, socket, WEB_JAVA_SOCKET_INPUT, 0);
      if (webJavaFailed(env, box) === 0) {
        webBoxPost(box, WEB_RAW_HEAD, 0, 0, 0);
        if (webJavaPump(env, box, stream) !== 0) webBoxPost(box, WEB_RAW_END, 0, 0, 0);
      }
    }
    webJavaForget(env, box, 8);
    webJavaForget(env, box, 24);
    webJavaForget(env, box, 32);
    webEnvPop(env, 0);
    jniThreadEnd();
  }
  webBoxDrop(box);
  return 0;
}
abi.c(ntsc_web_java_wire);

function webJavaSend(env: ptr, box: ptr, record: ptr): void {
  webEnvPush(env, 8);
  const length = mem.readUsize(record, 16);
  const array = webEnvArray(env, length);
  if (webJavaFailed(env, box) === 0) {
    webEnvWrite(env, array, 0, length, webRecordBytes(record));
    const socket = webJavaOwn(env, box, 0);
    const output = webJavaAsk(env, WEB_CALL_OBJECT, socket, WEB_JAVA_SOCKET_OUTPUT, 0);
    if (webJavaFailed(env, box) === 0) {
      webJavaCall(env, WEB_CALL_VOID, output, mem.readUsize(webJavaTable, WEB_JAVA_WRITE), array, 0, length, 0);
      if (webJavaFailed(env, box) === 0) webBoxPost(box, WEB_RAW_WRITTEN, 0, 0, 0);
    }
  }
  webEnvPop(env, 0);
}

/** Sends what the program left, and ends the connection when it is done with it. */
function ntsc_web_java_wire_out(box: ptr): usize {
  const env = jniThreadEnv();
  if (env !== 0) {
    webEnvPush(env, 8);
    let record = webOutNext(box);
    while (record !== 0) {
      webJavaSend(env, box, record);
      webJavaFree(record);
      record = webOutNext(box);
    }
    const socket = webJavaOwn(env, box, 0);
    if (socket !== 0) webJavaAsk(env, WEB_CALL_VOID, socket, WEB_JAVA_SOCKET_CLOSE, 0);
    if ((webEnvFailed(env) & 255) !== 0) webEnvClear(env);
    webJavaForget(env, box, 0);
    webOutClear(box);
    webEnvPop(env, 0);
    jniThreadEnd();
  }
  webBoxDrop(box);
  return 0;
}
abi.c(ntsc_web_java_wire_out);

// ---- for the program's thread --------------------------------------------------

function ntsc_web_java_table(table: ptr): void {
  webJavaTable = table;
}
abi.c(ntsc_web_java_table);

/** Whether there is a Java to call. `find` is JNI_GetCreatedJavaVMs when the system lets the program see it. */
function ntsc_web_java_ready(find: ptr): u32 {
  return jniReady(find) !== 0 && jniThreadEnv() !== 0 ? 1 : 0;
}
abi.c(ntsc_web_java_ready);

function webJavaTold(env: ptr, result: usize): usize {
  if ((webEnvFailed(env) & 255) === 0) return result;
  webEnvClear(env);
  webJavaThrew = 1;
  return 0;
}

/** Whether a call threw since the last question. */
function ntsc_web_java_threw(): u32 {
  const threw = webJavaThrew;
  webJavaThrew = 0;
  return threw;
}
abi.c(ntsc_web_java_threw);

function ntsc_web_java_class(name: ptr): ptr {
  const env = jniThreadEnv();
  const local = webJavaTold(env, webEnvFindClass(env, name));
  if (local === 0) return 0;
  const type = webEnvGlobal(env, local);
  webEnvDropLocal(env, local);
  return type;
}
abi.c(ntsc_web_java_class);

function ntsc_web_java_method(type: ptr, name: ptr, signature: ptr, fixed: u32): ptr {
  const env = jniThreadEnv();
  if (fixed !== 0) return webJavaTold(env, webEnvStaticMethod(env, type, name, signature));
  return webJavaTold(env, webEnvMethod(env, type, name, signature));
}
abi.c(ntsc_web_java_method);

/** The references that the program's thread makes from here to ntsc_web_java_leave are freed there. */
function ntsc_web_java_enter(): void {
  webEnvPush(jniThreadEnv(), 32);
}
abi.c(ntsc_web_java_enter);

function ntsc_web_java_leave(): void {
  webEnvPop(jniThreadEnv(), 0);
}
abi.c(ntsc_web_java_leave);

function ntsc_web_java_text(bytes: ptr): ptr {
  const env = jniThreadEnv();
  return webJavaTold(env, webEnvText(env, bytes));
}
abi.c(ntsc_web_java_text);

function ntsc_web_java_bytes(bytes: ptr, length: usize): ptr {
  const env = jniThreadEnv();
  const array = webJavaTold(env, webEnvArray(env, length));
  if (array !== 0 && length > 0) webEnvWrite(env, array, 0, length, bytes);
  return array;
}
abi.c(ntsc_web_java_bytes);

function ntsc_web_java_call(kind: u32, object: ptr, method: ptr, a: usize, b: usize): usize {
  const env = jniThreadEnv();
  return webJavaTold(env, webJavaCall(env, kind, object, method, a, b, 0, 0));
}
abi.c(ntsc_web_java_call);

/** The box has the object from here on. */
function ntsc_web_java_give(box: ptr, word: usize, object: ptr): void {
  mem.writeUsize(box, WEB_BOX_OWN + word, webEnvGlobal(jniThreadEnv(), object));
}
abi.c(ntsc_web_java_give);
