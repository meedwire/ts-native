import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { androidVersionCode } from "./hosts.ts";
import { androidIcon, iosIcon, macIcon, versionNumbers, windowsResources } from "./icon.ts";

const root = mkdtempSync(join(tmpdir(), "ts-native-icon-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
// One pixel: every size is made from it.
const dot = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));

test("macOS: the sizes the system asks for, in one file", async () => {
  const icon = await macIcon(dot), view = new DataView(icon.buffer), names: string[] = [];
  for (let at = 8; at < icon.length; at += view.getUint32(at + 4)) names.push(new TextDecoder().decode(icon.subarray(at, at + 4)));
  expect(new TextDecoder().decode(icon.subarray(0, 4))).toBe("icns");
  expect(view.getUint32(4)).toBe(icon.length);
  expect(names).toEqual(["ic11", "ic12", "ic07", "ic08", "ic09", "ic10"]);
});

test("Windows: the pictures, their list and the version", async () => {
  const text = await windowsResources(dot, [1, 2, 3]);
  expect(text.match(/^bytes_\w+:/gm)).toEqual(["bytes_3_1:", "bytes_3_2:", "bytes_3_3:", "bytes_3_4:", "bytes_3_5:", "bytes_3_6:", "bytes_14_1:", "bytes_16_1:"]);
  expect((await windowsResources(null, [1, 0, 0])).match(/^bytes_\w+:/gm)).toEqual(["bytes_16_1:"]);
});

test("Android: the icon the system cuts, and the one of before", async () => {
  await androidIcon(dot, join(root, "res"));
  for (const file of ["mipmap-xxxhdpi/ic_launcher.png", "drawable-xxxhdpi/ic_launcher_whole.png", "mipmap-anydpi-v26/ic_launcher.xml"]) expect(existsSync(join(root, "res", file))).toBe(true);
});

test("iOS: the sizes of the phone and of the tablet", async () => {
  await iosIcon(dot, root);
  for (const name of ["60x60@2x", "60x60@3x", "76x76@2x~ipad", "83.5x83.5@2x~ipad"]) expect(existsSync(join(root, `icon${name}.png`))).toBe(true);
});

test("a version, in numbers", () => {
  expect([versionNumbers("1.2.3"), versionNumbers("2"), versionNumbers("1.2.3-beta.1")]).toEqual([[1, 2, 3], [2, 0, 0], [1, 2, 3]]);
  expect([androidVersionCode("1.2.3"), androidVersionCode("0.0.0")]).toEqual([1002003, 1]);
  expect(androidVersionCode("1.10.0")).toBeGreaterThan(androidVersionCode("1.9.9"));
});
