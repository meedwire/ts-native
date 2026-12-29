// The pictures of Android, by AImageDecoder: how large one is at once, so that the page has its place, and its texels from a thread. It
// turns a photo by its EXIF by itself. It came with API 30: without it pictures do not show.
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import type { PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { J_ASSET, J_BYTES, J_COPIED, J_COPY, J_DECODE, J_DECODER, J_DELETE, J_SOFT, J_STATE, J_STRIDE, J_TEXELS, J_THREAD, PICTURE_JOB, ntuiPictureThread } from "./quad-picture-thread.android.ts";
import { ntuiImageDecideDecode } from "@meedwire/ts-native-ui-engine/image-policy";

const pictureAndroid = foreign.lib("android");
const assetOpen = pictureAndroid.fn<(manager: ptr, path: utf8, mode: i32) => ptr>("AAssetManager_open");
const assetLength = pictureAndroid.fn<(asset: ptr) => usize>("AAsset_getLength");
const assetClose = pictureAndroid.fn<(asset: ptr) => void>("AAsset_close");
const pictureSymbol = foreign.lib("dl").fn<(library: ptr, symbol: utf8) => ptr>("dlsym");
const pictureLibc = foreign.lib("c");
const readerThreadCreate = pictureLibc.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const pictureGiven = pictureLibc.fn<(name: utf8) => string | null>("getenv");
const pictureFileOpen = pictureLibc.fn<(path: utf8, how: i32) => i32>("open");
const pictureFileSeek = pictureLibc.fn<(file: i32, at: isize, from: i32) => isize>("lseek");
const pictureFileRead = pictureLibc.fn<(file: i32, into: ptr, bytes: usize) => isize>("read");
const pictureFileClose = pictureLibc.fn<(file: i32) => i32>("close");
const threadJoin = pictureLibc.fn<(thread: ptr, result: ptr) => i32>("pthread_join");
const pictureOfAsset = foreign.indirect<(asset: ptr, out: ptr) => i32>();
const pictureOfBytes = foreign.indirect<(bytes: ptr, length: usize, out: ptr) => i32>();
const pictureHeader = foreign.indirect<(decoder: ptr) => ptr>();
const pictureAbout = foreign.indirect<(header: ptr) => i32>();
const pictureSet = foreign.indirect<(decoder: ptr, value: i32) => i32>();
const pictureTarget = foreign.indirect<(decoder: ptr, width: i32, height: i32) => i32>();
const pictureDelete = foreign.indirect<(decoder: ptr) => void>();

// ANDROID_BITMAP_FLAGS_ALPHA_OPAQUE
const OPAQUE = 1;
let pictureAssets = 0, pictureOut = 0;
/** Where the pictures of the program are when they are not in the app file: who opened the program says so. */
let pictureFolder = "";

export function hasPictureAssets(): boolean { return pictureAssets !== 0; }
export function setPictureAssets(manager: number): void {
  pictureAssets = manager;
  pictureFolder = pictureGiven("TS_NATIVE_APP_FILES") ?? "";
}

/** A file whole in the memory, which the caller lets go; nothing when it is not there. */
function fileCopy(path: string): { copy: number; copied: number } {
  const file = pictureFileOpen(path, 0);
  if (file < 0) return { copy: 0, copied: 0 };
  const size = pictureFileSeek(file, 0, 2), copy = size > 0 ? reserveRegion(size) : 0;
  pictureFileSeek(file, 0, 0);
  let done = 0;
  while (done < size) {
    const count = pictureFileRead(file, copy + done, size - done);
    if (count <= 0) break;
    done += count;
  }
  pictureFileClose(file);
  if (copy !== 0 && done < size) {
    forgetRegion(copy, size);
    return { copy: 0, copied: 0 };
  }
  return { copy, copied: copy === 0 ? 0 : size };
}

// Looked up among the libraries this one is linked to (`jnigraphics`, in the CMakeLists.txt of the host): one opened by hand is of the system,
// and its names are not seen from an app.
function decoderSymbol(name: string): number { return mem.addr(pictureSymbol(0, name)); }

// What the decoder read from is let go.
function forgetSource(asset: number, copy: number, copied: number): void {
  if (asset !== 0) assetClose(asset);
  if (copy !== 0) forgetRegion(copy, copied);
}
// BYTES: what was downloaded; without them SOURCE is a path in the assets of the app. MOST says the largest side to decode it to. Says at
// once how large the picture is, and leaves the texels to a thread.
export function openPicture(source: string, bytes: Uint8Array | undefined, most: (width: number, height: number) => number): PictureFile | undefined {
  if (bytes === undefined ? pictureAssets === 0 || source.indexOf("..") >= 0 : bytes.length === 0) return undefined;
  if (pictureOut === 0) pictureOut = reserveRegion(16);
  const packed = bytes === undefined && pictureFolder === "", create = decoderSymbol(packed ? "AImageDecoder_createFromAAsset" : "AImageDecoder_createFromBuffer");
  if (create === 0) return undefined;
  const asset = packed ? mem.addr(assetOpen(pictureAssets, source, 0)) : 0;
  const { copy, copied } = packed ? { copy: 0, copied: 0 } : bytes === undefined ? fileCopy(pictureFolder + "/" + source) : { copy: reserveRegion(bytes.length), copied: bytes.length };
  if (asset === 0 && copy === 0) return undefined;
  if (bytes !== undefined && copy !== 0) mem.copy(copy, mem.bytes(bytes), copied);
  if ((packed ? pictureOfAsset(create, asset, pictureOut) : pictureOfBytes(create, copy, copied, pictureOut)) !== 0) {
    forgetSource(asset, copy, copied);
    return undefined;
  }
  const decoder = mem.readUsize(pictureOut, 0), header = mem.addr(pictureHeader(decoderSymbol("AImageDecoder_getHeaderInfo"), decoder)), free = decoderSymbol("AImageDecoder_delete");
  const width = pictureAbout(decoderSymbol("AImageDecoderHeaderInfo_getWidth"), header), height = pictureAbout(decoderSymbol("AImageDecoderHeaderInfo_getHeight"), header);
  if (!ntuiImageDecideDecode(asset === 0 ? copied : assetLength(asset), width, height).allowed) {
    pictureDelete(free, decoder);
    forgetSource(asset, copy, copied);
    return undefined;
  }
  const opaque = pictureAbout(decoderSymbol("AImageDecoderHeaderInfo_getAlphaFlags"), header) === OPAQUE, less = Math.min(1, most(width, height) / Math.max(width, height));
  let across = Math.max(1, Math.round(width * less)), down = Math.max(1, Math.round(height * less));
  // RGBA of 8 bits, colors not multiplied by the alpha. The system does not make a picture smaller with them so: those come multiplied, and the
  // thread undoes it.
  pictureSet(decoderSymbol("AImageDecoder_setAndroidBitmapFormat"), decoder, 1);
  let smaller = across !== width || down !== height;
  if (smaller && pictureTarget(decoderSymbol("AImageDecoder_setTargetSize"), decoder, across, down) !== 0) {
    smaller = false;
    across = width;
    down = height;
  }
  const soft = smaller && !opaque;
  if (!soft) pictureSet(decoderSymbol("AImageDecoder_setUnpremultipliedRequired"), decoder, 1);
  const room = across * down * 4, address = reserveRegion(room), job = reserveRegion(PICTURE_JOB);
  mem.writeUsize(job, J_DECODE, decoderSymbol("AImageDecoder_decodeImage"));
  mem.writeUsize(job, J_DECODER, decoder);
  mem.writeUsize(job, J_TEXELS, address);
  mem.writeUsize(job, J_STRIDE, across * 4);
  mem.writeUsize(job, J_BYTES, room);
  mem.writeI32(job, J_SOFT, soft ? 1 : 0);
  mem.writeUsize(job, J_DELETE, free);
  mem.writeUsize(job, J_ASSET, asset);
  mem.writeUsize(job, J_COPY, copy);
  mem.writeUsize(job, J_COPIED, copied);
  if (readerThreadCreate(job + J_THREAD, 0, foreign.addressOf(ntuiPictureThread), job) !== 0) mem.writeI32(job, J_STATE, -1);
  return { width, height, across, down, address, room, job };
}
// 0 while it is decoded, then what `solid.ts` says of it, or -1 when its texels will not be there.
export function pictureState(file: PictureFile): number { return mem.readI32(file.job, J_STATE); }
export function closePicture(file: PictureFile): void {
  if (mem.readUsize(file.job, J_THREAD) !== 0) threadJoin(mem.readUsize(file.job, J_THREAD), 0);
  pictureDelete(mem.readUsize(file.job, J_DELETE), mem.readUsize(file.job, J_DECODER));
  forgetSource(mem.readUsize(file.job, J_ASSET), mem.readUsize(file.job, J_COPY), mem.readUsize(file.job, J_COPIED));
  forgetRegion(file.job, PICTURE_JOB);
}
