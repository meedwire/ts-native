// The pictures of macOS and iOS, by ImageIO: how large one is at once, so that the page has its place, and its texels from a thread.
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { framework } from "native:link";
import { mem } from "native:mem";
import { NSBundle, NSDictionary, NSNumber, NSURL } from "apple:Foundation";
import {
  kCGImagePropertyOrientation, kCGImagePropertyPixelHeight, kCGImagePropertyPixelWidth, kCGImageSourceCreateThumbnailFromImageAlways, kCGImageSourceCreateThumbnailWithTransform, kCGImageSourceShouldCache,
  kCGImageSourceThumbnailMaxPixelSize,
} from "apple:ImageIO";
import { ntuiImageDecideDecode } from "@meedwire/ts-native-ui-engine/image-policy";
import type { PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { PAGE_BYTES, PAGE_HEIGHT, PAGE_ROOM, PAGE_STATE, PAGE_TEXELS, PAGE_WIDTH, READ_BYTES, READ_COLORS, READ_FILE, READ_HOW, READ_JOB, READ_QUEUE, READ_TOLD, ntuiPictureRead, ntuiReadPictureThread } from "./picture-thread.ts";

framework("CoreFoundation");
framework("CoreGraphics");
framework("ImageIO");
framework("Accelerate");
const system = foreign.lib("c");
const room = system.fn<(at: usize, bytes: usize, may: i32, how: i32, file: i32, from: usize) => ptr>("mmap");
const clearedRoom = system.fn<(count: usize, bytes: usize) => usize>("calloc");
const symbolOf = system.fn<(library: isize, name: utf8) => ptr>("dlsym");
const background = system.fn<(quality: isize, flags: usize) => usize>("dispatch_get_global_queue");
const runOn = system.fn<(queue: usize, given: usize, run: ptr) => void>("dispatch_async_f");
const release = system.fn<(object: usize) => void>("CFRelease"), hold = system.fn<(object: ptr) => usize>("CFRetain");
const openData = system.fn<(data: usize, options: ptr) => usize>("CGImageSourceCreateWithData");
const dataWith = system.fn<(allocator: usize, bytes: usize, length: isize) => usize>("CFDataCreate");
const ownRoom = system.fn<(bytes: usize) => ptr>("malloc"), leaveRoom = system.fn<(at: usize) => void>("free");
const openFile = system.fn<(url: ptr, options: ptr) => usize>("CGImageSourceCreateWithURL");
const aboutOf = system.fn<(source: usize, at: usize, options: usize) => usize>("CGImageSourceCopyPropertiesAtIndex");
const colorsOf = system.fn<(name: usize) => usize>("CGColorSpaceCreateWithName");
const EVERYWHERE = -2, READ_WRITE = 3, OWN_MEMORY = 0x1002, USER_INITIATED = 0x19;

const folder = (NSBundle.mainBundle.resourcePath ?? "") + "/app-assets/";
let colors = 0;

function numberIn(about: NSDictionary, name: string): number {
  const said = about.objectForKey(name);
  return said === null ? 0 : NSNumber.cast(said)?.doubleValue ?? 0;
}
// What was downloaded, as the system reads it. 0 when there is no memory for it.
function dataOf(bytes: Uint8Array): number {
  const at = mem.addr(ownRoom(bytes.length + 1));
  if (at === 0) return 0;
  for (let i = 0; i < bytes.length; i++) mem.writeU8(at, i, bytes[i] ?? 0);
  const data = dataWith(0, at, bytes.length);
  leaveRoom(at);
  return data;
}
/**
 * What `setPictureReader` takes. BYTES: what was downloaded; without them SOURCE is a path in the pictures of the app. MOST says the largest
 * side to decode it to. Undefined when it is no picture, or one that is too large.
 */
export function readPicture(source: string, bytes: Uint8Array | undefined, most: (width: number, height: number) => number): PictureFile | undefined {
  if (bytes !== undefined && bytes.length === 0) return undefined;
  const options = NSDictionary.dictionaryWithObjectForKey(NSNumber.numberWithBool(false), kCGImageSourceShouldCache).nativeReference;
  let file = 0;
  if (bytes === undefined) file = openFile(NSURL.fileURLWithPath(folder + source).nativeReference, options);
  else {
    const data = dataOf(bytes);
    if (data === 0) return undefined;
    file = openData(data, options);
    // The source holds it.
    release(data);
  }
  if (file === 0) return undefined;
  const given = aboutOf(file, 0, 0);
  if (given === 0) { release(file); return undefined; }
  const about = NSDictionary.fromPointer(given), wide = numberIn(about, kCGImagePropertyPixelWidth), high = numberIn(about, kCGImagePropertyPixelHeight);
  // The last four orientations of EXIF lie on their side.
  const lies = numberIn(about, kCGImagePropertyOrientation) >= 5, width = lies ? high : wide, height = lies ? wide : high;
  release(given);
  if (!ntuiImageDecideDecode(bytes?.length ?? 0, width, height).allowed) { release(file); return undefined; }
  const side = most(width, height), less = Math.min(1, side / Math.max(width, height));
  // The system rounds the shorter side its own way: there is room for either.
  const bytesOfAll = (Math.floor(width * less) + 1) * (Math.floor(height * less) + 1) * 4, texels = mem.addr(room(0, bytesOfAll, READ_WRITE, OWN_MEMORY, -1, 0));
  // What `mmap` gives when there is none is -1.
  if (texels <= 0) { release(file); return undefined; }
  if (colors === 0) colors = colorsOf(mem.readUsize(symbolOf(EVERYWHERE, "kCGColorSpaceSRGB")));
  const how = NSDictionary.dictionaryWithObjectsForKeys(
    [NSNumber.numberWithBool(true), NSNumber.numberWithBool(true), NSNumber.numberWithDouble(side)],
    [kCGImageSourceCreateThumbnailFromImageAlways, kCGImageSourceCreateThumbnailWithTransform, kCGImageSourceThumbnailMaxPixelSize]);
  const job = clearedRoom(1, PAGE_BYTES), read = clearedRoom(1, READ_BYTES);
  mem.writeUsize(job, PAGE_TEXELS, texels);
  mem.writeUsize(job, PAGE_ROOM, bytesOfAll);
  mem.writeUsize(read, READ_JOB, job);
  mem.writeUsize(read, READ_FILE, file);
  mem.writeUsize(read, READ_HOW, hold(how.nativeReference));
  mem.writeUsize(read, READ_COLORS, colors);
  mem.writeUsize(read, READ_QUEUE, mem.addr(symbolOf(EVERYWHERE, "_dispatch_main_q")));
  mem.writeUsize(read, READ_TOLD, mem.addr(foreign.addressOf(ntuiPictureRead)));
  runOn(background(USER_INITIATED, 0), read, foreign.addressOf(ntuiReadPictureThread));
  return { width, height, across: 0, down: 0, address: texels, room: bytesOfAll, job };
}
/** 0 while it is decoded, 1 when its texels are there, -1 when they will not be. */
export function readState(file: PictureFile): number {
  const state = mem.readI32(file.job, PAGE_STATE);
  if (state === 1) {
    file.across = mem.readI32(file.job, PAGE_WIDTH);
    file.down = mem.readI32(file.job, PAGE_HEIGHT);
  }
  return state;
}
export function leavePicture(file: PictureFile): void { leaveRoom(file.job); }
