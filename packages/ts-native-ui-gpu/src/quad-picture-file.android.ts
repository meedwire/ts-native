// The pictures of Android, by AImageDecoder: how large one is at once, so that the page has its place, and its texels from a thread. It
// turns a photo by its EXIF by itself. It came with API 30: without it pictures do not show.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import type { PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { ntuiImageDecideDecode } from "@meedwire/ts-native-ui-engine/image-policy";

const pictureAndroid = foreign.lib("android");
const assetOpen = pictureAndroid.fn<(manager: ptr, path: utf8, mode: i32) => ptr>("AAssetManager_open");
const assetLength = pictureAndroid.fn<(asset: ptr) => usize>("AAsset_getLength");
const assetClose = pictureAndroid.fn<(asset: ptr) => void>("AAsset_close");
const pictureSymbol = foreign.lib("dl").fn<(library: ptr, symbol: utf8) => ptr>("dlsym");
const pictureLibc = foreign.lib("c");
const readerThreadCreate = pictureLibc.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const threadJoin = pictureLibc.fn<(thread: ptr, result: ptr) => i32>("pthread_join");
const pictureOfAsset = foreign.indirect<(asset: ptr, out: ptr) => i32>();
const pictureOfBytes = foreign.indirect<(bytes: ptr, length: usize, out: ptr) => i32>();
const pictureHeader = foreign.indirect<(decoder: ptr) => ptr>();
const pictureAbout = foreign.indirect<(header: ptr) => i32>();
const pictureSet = foreign.indirect<(decoder: ptr, value: i32) => i32>();
const pictureTarget = foreign.indirect<(decoder: ptr, width: i32, height: i32) => i32>();
const pictureDecode = foreign.indirect<(decoder: ptr, pixels: ptr, stride: usize, size: usize) => i32>();
const pictureDelete = foreign.indirect<(decoder: ptr) => void>();

// ANDROID_BITMAP_FLAGS_ALPHA_OPAQUE
const OPAQUE = 1;
let pictureAssets = 0, pictureOut = 0;

export function hasPictureAssets(): boolean { return pictureAssets !== 0; }
export function setPictureAssets(manager: number): void { pictureAssets = manager; }

// Looked up among the libraries this one is linked to (`jnigraphics`, in the CMakeLists.txt of the host): one opened by hand is of the system,
// and its names are not seen from an app.
function decoderSymbol(name: string): number { return mem.addr(pictureSymbol(0, name)); }
// What the thread of a picture is given: the function, its arguments, where it says it is done, whether the colors come multiplied by the
// alpha, and what the decoder reads while it works: an asset, or a copy of what was downloaded.
const PICTURE_JOB = 88, J_DECODE = 0, J_DECODER = 8, J_TEXELS = 16, J_STRIDE = 24, J_BYTES = 32, J_STATE = 40, J_SOFT = 44, J_THREAD = 48, J_DELETE = 56, J_ASSET = 64, J_COPY = 72, J_COPIED = 80;
export function ntuiPictureThread(job: usize): usize {
  const texels = mem.readUsize(job, J_TEXELS), bytes = mem.readUsize(job, J_BYTES);
  const failed = pictureDecode(mem.readUsize(job, J_DECODE), mem.readUsize(job, J_DECODER), texels, mem.readUsize(job, J_STRIDE), bytes);
  if (failed === 0 && mem.readI32(job, J_SOFT) !== 0) {
    for (let at = 0; at < bytes; at += 4) {
      const alpha = mem.readU8(texels, at + 3);
      if (alpha === 0 || alpha === 255) continue;
      for (let k = at; k < at + 3; k++) {
        const color = Math.floor((mem.readU8(texels, k) * 255 + alpha / 2) / alpha);
        mem.writeU8(texels, k, color > 255 ? 255 : color);
      }
    }
  }
  mem.writeI32(job, J_STATE, failed === 0 ? 1 : -1);
  return 0;
}
abi.c(ntuiPictureThread);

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
  const create = decoderSymbol(bytes === undefined ? "AImageDecoder_createFromAAsset" : "AImageDecoder_createFromBuffer");
  if (create === 0) return undefined;
  const asset = bytes === undefined ? mem.addr(assetOpen(pictureAssets, source, 0)) : 0, copied = bytes?.length ?? 0, copy = copied === 0 ? 0 : reserveRegion(copied);
  if (asset === 0 && copy === 0) return undefined;
  if (bytes !== undefined) for (let i = 0; i < copied; i++) mem.writeU8(copy, i, bytes[i] ?? 0);
  if ((bytes === undefined ? pictureOfAsset(create, asset, pictureOut) : pictureOfBytes(create, copy, copied, pictureOut)) !== 0) {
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
// 0 while it is decoded, 1 when its texels are there, -1 when they will not be.
export function pictureState(file: PictureFile): number { return mem.readI32(file.job, J_STATE); }
export function closePicture(file: PictureFile): void {
  if (mem.readUsize(file.job, J_THREAD) !== 0) threadJoin(mem.readUsize(file.job, J_THREAD), 0);
  pictureDelete(mem.readUsize(file.job, J_DELETE), mem.readUsize(file.job, J_DECODER));
  forgetSource(mem.readUsize(file.job, J_ASSET), mem.readUsize(file.job, J_COPY), mem.readUsize(file.job, J_COPIED));
  forgetRegion(file.job, PICTURE_JOB);
}
