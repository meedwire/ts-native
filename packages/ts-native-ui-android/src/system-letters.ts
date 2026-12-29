// The letters that no font of the app has, by the `Paint` of Android (`ts-native-ui-engine/box-tree/system-letters`): the system picks the font
// that has it, puts the marks in their places and makes one drawing of a sequence.
import { foreign } from "native:ffi";
import type { f32, i32, JNIEnv, ptr, u8, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { CANVAS_HEIGHT, CANVAS_WIDTH, PEN_X, PEN_Y, SYSTEM_SIZE, type SystemLetters } from "@meedwire/ts-native-ui-engine/box-tree/system-letters";

// What names a method or a field of Java is a word of 64 bits that only Java reads: `ptr`. As `usize` it ends the program above 2^53 (KNOWN_ISSUES §656).
const table = foreign.table("jni", { receiver: 0 });
const findClass = table.fn<(env: JNIEnv, name: utf8) => usize>("FindClass");
const methodOf = table.fn<(env: JNIEnv, kind: usize, name: utf8, signature: utf8) => ptr>("GetMethodID");
const staticOf = table.fn<(env: JNIEnv, kind: usize, name: utf8, signature: utf8) => ptr>("GetStaticMethodID");
const fieldOf = table.fn<(env: JNIEnv, kind: usize, name: utf8, signature: utf8) => ptr>("GetStaticFieldID");
const readField = table.fn<(env: JNIEnv, kind: usize, field: ptr) => usize>("GetStaticObjectField");
const create = table.fn<(env: JNIEnv, kind: usize, method: ptr, args: usize) => usize>("NewObjectA");
const callStatic = table.fn<(env: JNIEnv, kind: usize, method: ptr, args: usize) => usize>("CallStaticObjectMethodA");
const call = table.fn<(env: JNIEnv, object: usize, method: ptr, args: usize) => void>("CallVoidMethodA");
const callObject = table.fn<(env: JNIEnv, object: usize, method: ptr, args: usize) => usize>("CallObjectMethodA");
const callFloat = table.fn<(env: JNIEnv, object: usize, method: ptr, args: usize) => f32>("CallFloatMethodA");
const callFlag = table.fn<(env: JNIEnv, object: usize, method: ptr, args: usize) => u8>("CallBooleanMethodA");
const pin = table.fn<(env: JNIEnv, object: usize) => usize>("NewGlobalRef");
const stringOf = table.fn<(env: JNIEnv, units: usize, count: i32) => usize>("NewString");
const directBufferOf = table.fn<(env: JNIEnv, address: usize, bytes: usize) => usize>("NewDirectByteBuffer");
const pushFrame = table.fn<(env: JNIEnv, room: i32) => i32>("PushLocalFrame");
const popFrame = table.fn<(env: JNIEnv, result: usize) => usize>("PopLocalFrame");

// ANTI_ALIAS | FILTER_BITMAP | LINEAR_TEXT | SUBPIXEL_TEXT. INK, red and blue: what a letter with no colors of its own is drawn in, to tell it.
const PAINT_FLAGS = 0x1 | 0x2 | 0x40 | 0x80, INK = 0xffff00ff | 0, ROOM = 16, LONGEST = 512;

// ENV is of the thread that calls this, which is the one that measures and draws.
export function androidLetters(env: JNIEnv): SystemLetters {
  // All of it waits for the first letter: most apps have none. ARGS: up to four, 8 bytes each. UNITS: the letter in UTF-16.
  let args = 0, units = 0, regular = 0, emphasized = 0, bitmap = 0, surface = 0;
  let widthOf: ptr = 0, has: ptr = 0, drawText: ptr = 0, erase: ptr = 0, copyTo: ptr = 0;
  function paintOf(face: string): number {
    const kind = findClass(env, "android/graphics/Paint"), faces = findClass(env, "android/graphics/Typeface");
    mem.writeI32(args, 0, PAINT_FLAGS);
    const paint = pin(env, create(env, kind, methodOf(env, kind, "<init>", "(I)V"), args));
    mem.writeF32(args, 0, SYSTEM_SIZE);
    call(env, paint, methodOf(env, kind, "setTextSize", "(F)V"), args);
    mem.writeI32(args, 0, INK);
    call(env, paint, methodOf(env, kind, "setColor", "(I)V"), args);
    mem.writeUsize(args, 0, readField(env, faces, fieldOf(env, faces, face, "Landroid/graphics/Typeface;")));
    callObject(env, paint, methodOf(env, kind, "setTypeface", "(Landroid/graphics/Typeface;)Landroid/graphics/Typeface;"), args);
    return paint;
  }
  function begin(): void {
    args = reserveRegion(32);
    units = reserveRegion(LONGEST * 2);
    pushFrame(env, ROOM);
    regular = paintOf("DEFAULT");
    emphasized = paintOf("DEFAULT_BOLD");
    const kind = findClass(env, "android/graphics/Paint"), bitmaps = findClass(env, "android/graphics/Bitmap"), surfaces = findClass(env, "android/graphics/Canvas"), layouts = findClass(env, "android/graphics/Bitmap$Config");
    widthOf = methodOf(env, kind, "measureText", "(Ljava/lang/String;)F");
    has = methodOf(env, kind, "hasGlyph", "(Ljava/lang/String;)Z");
    drawText = methodOf(env, surfaces, "drawText", "(Ljava/lang/String;FFLandroid/graphics/Paint;)V");
    erase = methodOf(env, bitmaps, "eraseColor", "(I)V");
    copyTo = methodOf(env, bitmaps, "copyPixelsToBuffer", "(Ljava/nio/Buffer;)V");
    mem.writeI32(args, 0, CANVAS_WIDTH);
    mem.writeI32(args, 8, CANVAS_HEIGHT);
    mem.writeUsize(args, 16, readField(env, layouts, fieldOf(env, layouts, "ARGB_8888", "Landroid/graphics/Bitmap$Config;")));
    bitmap = pin(env, callStatic(env, bitmaps, staticOf(env, bitmaps, "createBitmap", "(IILandroid/graphics/Bitmap$Config;)Landroid/graphics/Bitmap;"), args));
    mem.writeUsize(args, 0, bitmap);
    surface = pin(env, create(env, surfaces, methodOf(env, surfaces, "<init>", "(Landroid/graphics/Bitmap;)V"), args));
    popFrame(env, 0);
  }
  // The UTF-8 there as a string of Java; ONLY_FIRST: just its first code point. 0: it is longer than any letter.
  function textOf(bytes: number, count: number, onlyFirst: boolean): number {
    let length = 0;
    for (let at = 0; at < count && (at === 0 || !onlyFirst);) {
      const first = mem.readU8(bytes, at), size = first < 0x80 ? 1 : first < 0xe0 ? 2 : first < 0xf0 ? 3 : 4;
      let point = size === 1 ? first : first & (0x7f >> size);
      for (let i = 1; i < size; i++) point = (point << 6) | (mem.readU8(bytes, at + i) & 63);
      at += size;
      if (length + 2 > LONGEST) return 0;
      if (point > 0xffff) {
        mem.writeU16(units, length * 2, 0xd7c0 + (point >> 10));
        length += 1;
        point = 0xdc00 | (point & 1023);
      }
      mem.writeU16(units, length * 2, point);
      length += 1;
    }
    return stringOf(env, units, length);
  }
  return {
    measure: (bytes: number, count: number, bold: boolean): number => {
      if (args === 0) begin();
      const paint = bold ? emphasized : regular;
      pushFrame(env, ROOM);
      const text = textOf(bytes, count, false);
      mem.writeUsize(args, 0, text);
      let width = -1;
      // A letter with marks has no drawing of its own: its first code point says whether some font has it.
      let found = text !== 0 && callFlag(env, paint, has, args) !== 0;
      if (text !== 0 && !found) {
        mem.writeUsize(args, 0, textOf(bytes, count, true));
        found = callFlag(env, paint, has, args) !== 0;
        mem.writeUsize(args, 0, text);
      }
      if (found) width = callFloat(env, paint, widthOf, args) / SYSTEM_SIZE;
      popFrame(env, 0);
      return width;
    },
    draw: (bytes: number, count: number, bold: boolean, canvas: number): number => {
      if (args === 0) begin();
      pushFrame(env, ROOM);
      mem.writeI32(args, 0, 0);
      call(env, bitmap, erase, args);
      const text = textOf(bytes, count, false);
      if (text === 0) { popFrame(env, 0); return 0; }
      mem.writeUsize(args, 0, text);
      mem.writeF32(args, 8, PEN_X);
      mem.writeF32(args, 16, PEN_Y);
      mem.writeUsize(args, 24, bold ? emphasized : regular);
      call(env, surface, drawText, args);
      // Red, green, blue and alpha, the first three multiplied by it: what the sheet has.
      mem.writeUsize(args, 0, directBufferOf(env, canvas, CANVAS_WIDTH * CANVAS_HEIGHT * 4));
      call(env, bitmap, copyTo, args);
      popFrame(env, 0);
      for (let i = 0; i < CANVAS_WIDTH * CANVAS_HEIGHT; i++) {
        const texel = mem.readU32(canvas, i * 4), alpha = texel >>> 24;
        if ((texel & 0xffffff) !== (alpha << 16 | alpha)) return 2;
      }
      for (let i = 0; i < CANVAS_WIDTH * CANVAS_HEIGHT; i++) mem.writeU8(canvas, i, mem.readU8(canvas, i * 4 + 3));
      return 1;
    },
  };
}
