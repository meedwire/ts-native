// The icon of an app: one PNG of the project, square and of 1024 pixels at best, in the format of each system. A program of its own, because
// Bun gives pictures only to who can wait and the builds of `hosts.ts` cannot:
//   bun icon.ts <png> macos <icon.icns> | windows <resources.s> | android <folder of `res`> | ios <the bundle>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Not yet in the types of Bun that the repository uses.
declare module "bun" {
  class Image {
    constructor(picture: Uint8Array);
    resize(width: number, height: number): Image;
    png(): Image;
    bytes(): Promise<Uint8Array>;
  }
}
const at = async (picture: Uint8Array, size: number): Promise<Uint8Array> => new Uint8Array(await new Bun.Image(picture).resize(size, size).png().bytes());

function together(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let next = 0;
  for (const part of parts) { out.set(part, next); next += part.length; }
  return out;
}

// A list of pictures, each one after its name of four letters and its size, big end first.
const MAC_SIZES: [string, number][] = [["ic11", 32], ["ic12", 64], ["ic07", 128], ["ic08", 256], ["ic09", 512], ["ic10", 1024]];
export async function macIcon(picture: Uint8Array): Promise<Uint8Array> {
  const part = (name: string, size: number): Uint8Array => {
    const head = new Uint8Array(8);
    head.set(new TextEncoder().encode(name));
    new DataView(head.buffer).setUint32(4, size + 8);
    return head;
  };
  const inside = together((await Promise.all(MAC_SIZES.map(async ([name, size]) => { const png = await at(picture, size); return [part(name, png.length), png]; }))).flat());
  return together([part("icns", inside.length), inside]);
}

// The resources of a program for Windows as assembly: a tree of kind, number and language, then where each piece is, then the pieces.
// `rva` is the only thing the linker has to fill. `program` is the version of the app, that the properties of the file show.
const WINDOWS_SIZES = [16, 24, 32, 48, 64, 256];
export async function windowsResources(picture: Uint8Array | null, version: [number, number, number]): Promise<string> {
  const pictures = picture ? await Promise.all(WINDOWS_SIZES.map((size) => at(picture, size))) : [];
  const group = new DataView(new ArrayBuffer(6 + 14 * pictures.length));
  group.setUint16(2, 1, true);
  group.setUint16(4, pictures.length, true);
  pictures.forEach((png, i) => {
    const line = 6 + 14 * i, size = WINDOWS_SIZES[i] ?? 0;
    group.setUint8(line, size & 255);
    group.setUint8(line + 1, size & 255);
    group.setUint16(line + 4, 1, true);
    group.setUint16(line + 6, 32, true);
    group.setUint32(line + 8, png.length, true);
    group.setUint16(line + 12, i + 1, true);
  });
  const kinds: [number, Uint8Array[]][] = [[16, [windowsVersion(version)]]];
  if (picture) kinds.unshift([3, pictures], [14, [new Uint8Array(group.buffer)]]);
  const folder = (count: number): string => `.long 0,0,0\n.short 0,${count}`, lines = ['.section .rsrc,"dr"', ".balign 4", "tree:", folder(kinds.length)];
  const pieces = kinds.flatMap(([kind, all]) => all.map((bytes, i) => ({ name: `${kind}_${i + 1}`, bytes })));
  for (const [kind] of kinds) lines.push(`.long ${kind}, kind_${kind} - tree + 0x80000000`);
  for (const [kind, all] of kinds) lines.push(`kind_${kind}:`, folder(all.length), ...all.map((_, i) => `.long ${i + 1}, number_${kind}_${i + 1} - tree + 0x80000000`));
  for (const { name } of pieces) lines.push(`number_${name}:`, folder(1), `.long 1033, about_${name} - tree`);
  for (const { name, bytes } of pieces) lines.push(`about_${name}:`, `.rva bytes_${name}`, `.long ${bytes.length},0,0`);
  for (const { name, bytes } of pieces) {
    lines.push(".balign 4", `bytes_${name}:`);
    for (let i = 0; i < bytes.length; i += 64) lines.push(`.byte ${bytes.subarray(i, i + 64).join(",")}`);
  }
  return lines.join("\n") + "\n";
}
// VS_VERSIONINFO with only its fixed part.
function windowsVersion([major, minor, patch]: [number, number, number]): Uint8Array {
  const key = "VS_VERSION_INFO", out = new DataView(new ArrayBuffer(40 + 52));
  out.setUint16(0, out.byteLength, true);
  out.setUint16(2, 52, true);
  for (let i = 0; i < key.length; i++) out.setUint16(6 + i * 2, key.charCodeAt(i), true);
  const number = [major * 65536 + minor, patch * 65536];
  [0xfeef04bd, 0x10000, ...number, ...number, 0x3f, 0, 0x40004, 1, 0, 0, 0].forEach((word, i) => out.setUint32(40 + i * 4, word, true));
  return new Uint8Array(out.buffer);
}

// The system cuts an icon in the shape it likes: the picture fits the middle, which is what always shows, and is behind itself too, larger.
export async function androidIcon(picture: Uint8Array, folder: string): Promise<void> {
  const put = (path: string, what: Uint8Array | string): void => { mkdirSync(dirname(join(folder, path)), { recursive: true }); writeFileSync(join(folder, path), what); };
  put("mipmap-xxxhdpi/ic_launcher.png", await at(picture, 192));
  put("drawable-xxxhdpi/ic_launcher_whole.png", await at(picture, 432));
  put("mipmap-anydpi-v26/ic_launcher.xml", `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_whole" />
    <foreground><inset android:drawable="@drawable/ic_launcher_whole" android:inset="16.7%" /></foreground>
</adaptive-icon>
`);
}

// The names that `CFBundleIconFiles` of the bundle stands for: how large in points, and how many pixels a point has.
const IOS_SIZES: [string, number][] = [["60x60@2x", 120], ["60x60@3x", 180], ["76x76@2x~ipad", 152], ["83.5x83.5@2x~ipad", 167]];
export async function iosIcon(picture: Uint8Array, bundle: string): Promise<void> {
  for (const [name, size] of IOS_SIZES) writeFileSync(join(bundle, `icon${name}.png`), await at(picture, size));
}

// "1.2.3" and shorter ones; what follows a third number ("1.2.3-beta") has no place in a number.
export function versionNumbers(version: string): [number, number, number] {
  const [major = 0, minor = 0, patch = 0] = version.split(/[.+-]/, 3).map((part) => Number.parseInt(part, 10) || 0);
  return [major, minor, patch];
}

if (import.meta.main) {
  const [from = "", system, to = "", version = "1.0.0"] = process.argv.slice(2), picture = from === "" ? null : new Uint8Array(readFileSync(from));
  mkdirSync(dirname(to), { recursive: true });
  if (system === "windows") writeFileSync(to, await windowsResources(picture, versionNumbers(version)));
  else if (picture && system === "macos") writeFileSync(to, await macIcon(picture));
  else if (picture && system === "android") await androidIcon(picture, to);
  else if (picture && system === "ios") await iosIcon(picture, to);
  else throw new Error("bun icon.ts <png> macos|windows|android|ios <where> [version]");
}
