// The pictures of the page, by number: documents of svg and files. A svg is kept, at the size it has on the screen, as marks: rects, and
// masks that go to the sheet of the glyphs. A file is a texture of its own.
import "native:string";
import { Map } from "native:map";
import { mem } from "native:mem";
import { NTUI_IMAGE_SCHEME_HTTPS, NTUI_IMAGE_SCHEME_HTTP, ntuiImageClassifyScheme, ntuiImageDecideSource } from "../image-policy.ts";
import { ntuiImageSelectedDensity, ntuiImageSelectFromSrcset } from "../image-source.ts";
import type { NtuiSvgNode } from "../svg/svg-document.ts";
import { MARK, MASK_WIDTH, forgetLayers, layMarks, markCount, markTable, maskHeight, maskRight, maskTable, shapeCount, writeColors } from "../svg/svg-marks.ts";
import { ntuiSvgAssetDocument, ntuiSvgDataDocument, ntuiSvgDocNaturalHeight, ntuiSvgDocNaturalWidth, ntuiSvgDocSized, ntuiSvgDocUsesCurrentColor, ntuiSvgDocumentMark, ntuiSvgRegister } from "../svg/svg-registry.ts";
import { reserveRegion } from "./memory";
import { AUTO, F_NONE, FIT_NONE, L_PICTURE, N_H, N_SPAN, N_W, NODE, S_FIT, S_FLAGS, S_GRADIENT, S_H, S_PAINT, S_W, styleOf } from "./tables";

// A picture at one size. IMAGE: the number of its texture, whose texels (rgba8) are at ADDRESS; 0 = it is painted with COUNT marks, at MARKS,
// and the masks they are cut from are at ADDRESS, a byte per texel, ACROSS x DOWN. Those have SOURCE for a number in a copy, and PLACED is
// the sheet they have a place in. A texture may be smaller than the ACROSS x DOWN it was asked for. APART: no mark is over another.
export interface PictureCover {
  width: number; height: number; ink: number; address: number; room: number; image: number;
  count: number; marks: number; across: number; down: number; apart: boolean; source: number; placed: number; left: number; top: number;
}
export interface Picture {
  id: number;
  source: string;
  // The document, or -1 for a file.
  svg: number;
  // Part of it has the color of the text around it.
  inked: boolean;
  // px, 0 while they are not known.
  width: number;
  height: number;
  // The size is its own, and not only the proportions of a svg that takes the size it is given.
  sized: boolean;
  // Of a file: pixels of the file per px.
  density: number;
  // 0 while a file is not read, 1 when it is there, -1 when it will not be, for a REASON.
  state: number;
  reason: string;
  covers: PictureCover[];
  // Of the network. SEEN is the last painting of a box that shows it while it was not there (0 = none), and NEAR how many px a box of it was
  // from being seen when the page was last looked at, Infinity for too many. Only one of those is asked for.
  // Of any file, ACROSS x DOWN: the most device px it took, Infinity for all it has. ASKED: the largest side it was asked for with, 0 = not yet.
  far: boolean;
  seen: number;
  across: number;
  down: number;
  asked: number;
  // The last painting that showed a file, and when it was first found out of the page after that, -1 = not yet.
  painted: number;
  // The last box that was looked at since its texels came: a number of its size, -1 = none.
  box: number;
  away: number;
  near: number;
}
// A file that was opened. It is WIDTH x HEIGHT, and its texels, ACROSS x DOWN of them, are known when it is decoded. ROOM: the bytes at ADDRESS.
// JOB is where the thread says how it goes.
export interface PictureFile { width: number; height: number; across: number; down: number; address: number; room: number; job: number }
// A texture to make, in place of another one (0 = none).
export interface PictureUpload { image: number; width: number; height: number; address: number; drops: number; solid: boolean }

const NO_PICTURE: Picture = { id: 0, source: "", svg: -1, inked: false, width: 0, height: 0, sized: false, density: 1, state: 0, reason: "", covers: [], far: false, seen: 0, across: 0, down: 0, asked: 0, painted: 0, box: -1, away: -1, near: Infinity };
// What an element that is a component of the system shows: the page is open there.
export const HOLE = 1;
export const pictures: Picture[] = [NO_PICTURE, { ...NO_PICTURE, id: HOLE, state: 1 }];
const pictureIds = new Map<string, number>();
// What the host still has to do: files to read, and textures to make.
export const wantedPictures: Picture[] = [];
export const pictureUploads: PictureUpload[] = [];
const COVER_BYTES = 1 << 26;
const coverTable = reserveRegion(COVER_BYTES);
let coverTop = 0, imageCount = 0;
// How many pictures are there or will never be.
export let picturesSettled = 0;
// How many times the page was painted, and how many times a painting found a picture of the network that has to be asked for.
export let paintings = 0;
export let picturesSeen = 0;
// The covers in the sheet, by the number a copy has for them.
export const sheetCovers: PictureCover[] = [];

function addPicture(key: string, source: string, svg: number, density: number): number {
  const id = pictures.length, no = svg < 0 ? ntuiImageDecideSource(source, false, []).reason : "", scheme = svg < 0 ? ntuiImageClassifyScheme(source) : 0;
  pictures.push({
    id, source, svg, density, sized: svg < 0 || ntuiSvgDocSized(svg), state: svg >= 0 ? 1 : no.length > 0 ? -1 : 0, reason: no, inked: svg >= 0 && ntuiSvgDocUsesCurrentColor(svg),
    width: svg < 0 ? 0 : ntuiSvgDocNaturalWidth(svg), height: svg < 0 ? 0 : ntuiSvgDocNaturalHeight(svg), covers: [],
    far: scheme === NTUI_IMAGE_SCHEME_HTTPS || scheme === NTUI_IMAGE_SCHEME_HTTP, seen: 0, across: 0, down: 0, asked: 0, painted: 0, box: -1, away: -1, near: Infinity,
  });
  pictureIds.set(key, id);
  if (pictures[id]!.state === 0) wantedPictures.push(pictures[id]!); else picturesSettled += 1;
  return id;
}
export function svgPicture(key: string, node: NtuiSvgNode): number {
  return pictureIds.get(key) ?? addPicture(key, "", ntuiSvgRegister(key, node), 1);
}
export function filePicture(src: string, srcset: string, density: number): number {
  const chosen = srcset.length > 0 ? ntuiImageSelectFromSrcset(srcset, density, 0) : "", source = chosen.length > 0 ? chosen : src;
  if (source.length === 0) return 0;
  const own = chosen.length > 0 ? ntuiImageSelectedDensity() : 1, key = own + " " + source, known = pictureIds.get(key);
  return known ?? addPicture(key, source, source.startsWith("data:image/svg+xml") ? ntuiSvgDataDocument(source) : ntuiSvgAssetDocument(source), own > 0 ? own : 1);
}
// How large a file is, in texels.
export function pictureSized(id: number, width: number, height: number): void {
  const picture = pictures[id];
  if (picture === undefined) return;
  picture.width = width / picture.density;
  picture.height = height / picture.density;
}
export function paintingStarts(): void { paintings += 1; }
// A box takes ACROSS x DOWN device px for a file: `sideFor` says how large it is asked for.
export function pictureTakes(picture: Picture, across: number, down: number): void {
  if (across > picture.across) picture.across = across;
  if (down > picture.down) picture.down = down;
}
// The node from N on, before END, that shows a picture or may have some behind it. SKIP: what of its look leaves it out, with all in it.
export function nextShown(n: number, end: number, skip: number): number {
  while (n < end) {
    const s = styleOf(n), look = mem.readI32(s, S_PAINT);
    if ((mem.readI32(s, S_FLAGS) & F_NONE) !== 0 || (look & skip) !== 0) { n += mem.readI32(n, N_SPAN) * NODE; continue; }
    if ((look & L_PICTURE) !== 0 || mem.readI32(s, S_GRADIENT) < 0) return n;
    n += NODE;
  }
  return end;
}
// The box N takes that for its picture: all it has where the box waits for its size.
export function boxTakes(picture: Picture, n: number, perUnit: number): void {
  const s = styleOf(n);
  if (perUnit === Infinity || mem.readI32(s, S_FIT) === FIT_NONE || (mem.readI32(s, S_W) === AUTO && mem.readI32(s, S_H) === AUTO)) pictureTakes(picture, Infinity, Infinity);
  else pictureTakes(picture, mem.readI32(n, N_W) * perUnit, mem.readI32(n, N_H) * perUnit);
}
// The same, of a box that is painted. BOX: the number of its size, and the picture is looked at only when it is not the one of the last box.
export function seePicture(picture: Picture, across: number, down: number, box: number): void {
  const state = picture.state, grows = across > picture.across || down > picture.down;
  pictureTakes(picture, across, down);
  if (state === 0) {
    if (!picture.far) return;
    if (picture.seen === 0) picturesSeen += 1;
    picture.seen = paintings;
    return;
  }
  if (state < 0) return;
  const first = picture.box < 0;
  picture.box = box;
  if (!first && !grows) return;
  // One that came before it was seen.
  if (picture.seen === 0) picture.seen = paintings;
  const cover = picture.covers[0];
  if (cover === undefined || picture.asked === 0) return;
  const most = sideFor(picture, Math.round(picture.width * picture.density), Math.round(picture.height * picture.density));
  if (most <= picture.asked) return;
  picture.asked = most;
  picture.seen = paintings;
  picturesSeen += 1;
  wantedPictures.push(picture);
}
// The largest side to decode a file of WIDTH x HEIGHT to, so that it covers the boxes that show it. By steps: a box that grows does not
// ask for a size a frame. A box that waits for the size of the file shows all of it, and one that waits for a side of it goes by the other.
export function sideFor(picture: Picture, width: number, height: number): number {
  const whole = Math.max(width, height);
  if (picture.across === 0 && picture.down === 0) return whole;
  const enough = whole * Math.min(1, Math.max(picture.across / width, picture.down / height));
  return Math.min(stepOver(enough), whole);
}
// The step a side goes up to: a power of two or three quarters of one, so that no picture has twice the texels it shows.
export function stepOver(side: number): number {
  let step = 64;
  while (step < side) step *= 2;
  return step > 64 && step * 0.75 >= side ? step * 0.75 : step;
}
// One that was lost is asked for again.
export function pictureWanted(id: number): void {
  const picture = pictures[id];
  if (picture === undefined || picture.state >= 0) return;
  picture.state = 0;
  picture.reason = "";
  wantedPictures.push(picture);
}
// A file that was read: rgba8 texels, ACROSS x DOWN of them, that stay where they are until they are uploaded. The file is WIDTH x HEIGHT.
// SOLID: nothing shows through any of them.
export function pictureRead(id: number, width: number, height: number, address: number, across = width, down = height, solid = false): void {
  const picture = pictures[id];
  if (picture === undefined) return;
  pictureSized(id, width, height);
  // The same picture with more texels is no news for the app.
  if (picture.state !== 1) picturesSettled += 1;
  picture.state = 1;
  imageCount += 1;
  const drops = picture.covers[0]?.image ?? 0;
  // What its boxes take is looked at again: it may have grown while this was decoded.
  picture.box = -1;
  // One that came before it was seen leaves as if it had been seen now.
  if (picture.far && picture.seen === 0) picture.painted = paintings;
  picture.covers = [{ width: across, height: down, ink: 0, address, room: across * down * 4, image: imageCount, count: 0, marks: 0, across: 0, down: 0, apart: false, source: 0, placed: -1, left: 0, top: 0 }];
  pictureUploads.push({ image: imageCount, width: across, height: down, address, drops, solid });
}

export function pictureLost(id: number, reason: string): void {
  const picture = pictures[id];
  if (picture === undefined || picture.state !== 0) return;
  picture.state = -1;
  picture.reason = reason;
  picturesSettled += 1;
}

// How many sizes of a picture are kept, and the largest side of one that is a texture.
const SIZES = 16, MOST = 2048;
// The marks of a picture at a size in device px.
export function coverOf(picture: Picture, width: number, height: number): PictureCover | undefined {
  for (const cover of picture.covers) if (cover.image === 0 && cover.width === width && cover.height === height) return cover;
  if (!ntuiSvgDocumentMark(picture.svg, width, height)) return undefined;
  const across = (maskRight + 7) & ~7, bytes = across * maskHeight, cover = roomFor(picture, bytes + markCount * MARK, 0);
  if (cover === undefined) return undefined;
  cover.width = width;
  cover.height = height;
  cover.across = across;
  cover.down = maskHeight;
  cover.marks = cover.address + bytes;
  cover.count = markCount;
  cover.apart = shapeCount === 1;
  cover.placed = -1;
  for (let y = 0; y < maskHeight; y++) mem.copy(cover.address + y * across, maskTable + y * MASK_WIDTH, across);
  mem.copy(cover.marks, markTable, markCount * MARK);
  return cover;
}
const GONE = -1;
// The texture of a file. One that gave it back, for being out of the page, is asked for again, once.
export function fileCover(picture: Picture): PictureCover | undefined {
  const cover = picture.covers[0];
  if (cover === undefined) {
    if (picture.painted !== GONE) return undefined;
    picture.seen = paintings;
    picturesSeen += 1;
    wantedPictures.push(picture);
  }
  picture.painted = paintings;
  picture.away = -1;
  return cover;
}
// Whether the last painting left it out.
export function pictureAway(picture: Picture): boolean { return picture.painted !== paintings; }
// Its texture was given back. The page keeps the place it has, and the app is told nothing.
export function pictureGone(picture: Picture): void {
  picture.covers = [];
  picture.painted = GONE;
  picture.asked = 0;
}
// It was asked for again and does not come: it is one that is lost, as any other.
export function pictureNotBack(picture: Picture): void {
  if (picture.state !== 1 || picture.covers.length > 0) return;
  picture.state = 0;
  picturesSettled -= 1;
}
// The picture as one texture: a file, or a svg that is turned or scaled, whose marks would come apart, or that is too much for marks.
export function flatOf(picture: Picture, wide: number, tall: number, ink: number): PictureCover | undefined {
  if (picture.svg < 0) return fileCover(picture);
  const color = picture.inked ? ink : 0;
  let shrink = Math.max(wide, tall, MOST) / MOST;
  for (const cover of picture.covers) if (cover.image !== 0 && cover.across === wide && cover.down === tall && cover.ink === color) return cover;
  let width = Math.max(1, Math.round(wide / shrink)), height = Math.max(1, Math.round(tall / shrink));
  while (!ntuiSvgDocumentMark(picture.svg, width, height)) {
    if (width < 64 && height < 64) return undefined;
    shrink *= 2;
    width = Math.max(1, Math.round(wide / shrink));
    height = Math.max(1, Math.round(tall / shrink));
  }
  const layer = layMarks(width, height, ink), bytes = width * height * 4, cover = layer === 0 ? undefined : roomFor(picture, bytes, 1);
  if (cover === undefined) return undefined;
  const drops = cover.image;
  cover.width = width;
  cover.height = height;
  cover.across = wide;
  cover.down = tall;
  cover.ink = color;
  writeColors(layer, width * height, cover.address);
  forgetLayers(bytes);
  imageCount += 1;
  cover.image = imageCount;
  pictureUploads.push({ image: imageCount, width, height, address: cover.address, drops, solid: false });
  return cover;
}
// A cover to write in, for marks or (1) a texture: another one, or the oldest that is large enough once there are many.
function roomFor(picture: Picture, bytes: number, flat: number): PictureCover | undefined {
  const covers = picture.covers;
  if (covers.length >= SIZES) {
    for (let i = 0; i < covers.length; i++) {
      const old = covers[i]!;
      if (old.room < bytes || (old.image === 0) === (flat === 1)) continue;
      covers.splice(i, 1);
      covers.push(old);
      return old;
    }
  }
  const room = (bytes + (bytes >> 1) + 15) & ~15;
  if (coverTop + room > COVER_BYTES) return undefined;
  const made: PictureCover = { width: 0, height: 0, ink: 0, address: coverTable + coverTop, room, image: 0, count: 0, marks: 0, across: 0, down: 0, apart: false, source: sheetCovers.length, placed: -1, left: 0, top: 0 };
  coverTop += room;
  sheetCovers.push(made);
  covers.push(made);
  return made;
}

// One period of a wavy line under a text, in the sheet of the glyphs: a curve that goes down and then up, as thick as THICK, with its middle MIDDLE
// device px below the top. The numbers are of Chrome.
const waves: Picture = { ...NO_PICTURE, covers: [] };
const WAVE_POINTS = 24;
export function waveLength(thick: number): number { return 1 + 2 * Math.floor(2 * thick + 1); }
function waveReach(thick: number): number { return 0.5 + Math.floor(3 * thick + 1); }
// How many whole px the curve goes above and below its middle.
export function waveRoom(thick: number): number { return Math.ceil(waveReach(thick) * 0.289 + thick / 2) + 1; }
export function waveCover(thick: number, middle: number): PictureCover | undefined {
  const across = waveLength(thick), down = waveRoom(thick) * 2 + 1, key = Math.round(middle * 16) * 65536 + Math.round(thick * 64);
  for (const cover of waves.covers) if (cover.ink === key) return cover;
  const cover = roomFor(waves, across * down, 0), reach = waveReach(thick) * 3;
  if (cover === undefined) return undefined;
  cover.ink = key;
  cover.across = across;
  cover.down = down;
  cover.placed = -1;
  for (let y = 0; y < down; y++) {
    for (let x = 0; x < across; x++) {
      let near = 1e9, fromX = 0, fromY = 0;
      for (let i = -WAVE_POINTS; i <= WAVE_POINTS * 2; i++) {
        const turns = Math.floor(i / WAVE_POINTS), u = i / WAVE_POINTS - turns, v = 1 - u;
        const toX = (turns + 1.5 * u * v + u * u * u) * across - x - 0.5, toY = middle + reach * u * v * (v - u) - y - 0.5;
        if (i > -WAVE_POINTS) {
          const dx = toX - fromX, dy = toY - fromY, k = limitedTo(-(fromX * dx + fromY * dy) / (dx * dx + dy * dy)), px = fromX + dx * k, py = fromY + dy * k;
          near = Math.min(near, px * px + py * py);
        }
        fromX = toX;
        fromY = toY;
      }
      mem.writeU8(cover.address, y * across + x, Math.round(limitedTo(thick / 2 + 0.5 - Math.sqrt(near)) * 255));
    }
  }
  return cover;
}
function limitedTo(k: number): number { return k < 0 ? 0 : k > 1 ? 1 : k; }
