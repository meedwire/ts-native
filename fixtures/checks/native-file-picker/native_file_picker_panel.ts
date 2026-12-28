// The files of macOS that the picker gives, from files that are only of this check, and its panel, opened where nobody sees it and closed at once.
import "native:string";
import { console } from "native:console";
import { Date } from "native:date";
import * as fs from "native:fs";
import { clearInterval, setInterval } from "native:timers";
import { NSApplication, NSOpenPanel } from "apple:AppKit";
import { NSDate, NSRunLoop, NSURL } from "apple:Foundation";
import { filterOf, FilePickerError, pickWith, type PickedFile, type PickOptions } from "../../../packages/native-file-picker/src/pick.ts";
import { fileAt } from "../../../packages/native-file-picker/src/file-url.ts";
import { askPanel, panelOf } from "../../../packages/native-file-picker/src/picker.macos.ts";

const folder = "/tmp/native-file-picker-" + Date.now();
fs.mkdirSync(folder);
const LARGE = 5 * 1024 * 1024 + 7;

function written(name: string, bytes: Uint8Array): string {
  fs.writeFileSync(folder + "/" + name, bytes);
  return folder + "/" + name;
}
const pick = (paths: string[], options: PickOptions): Promise<PickedFile[] | null> => pickWith(async () => paths.map((path) => fileAt(NSURL.fileURLWithPath(path))), options, true);
async function codeOf(paths: string[], options: PickOptions): Promise<string> {
  try { await pick(paths, options); } catch (error) { return error instanceof FilePickerError ? error.code : String(error); }
  return "none";
}

async function files(): Promise<void> {
  const large = new Uint8Array(LARGE);
  for (let i = 0; i < LARGE; i++) large[i] = (i * 31 + (i >> 8)) & 255;
  const photo = written("Pão de queijo.png", large), certificate = written("loja.PFX", new Uint8Array([48, 130, 0, 255])), empty = written("nada.txt", new Uint8Array(0));
  let turns = 0;
  const ticking = setInterval(() => { turns += 1; }, 1);
  const began = Date.now(), picked = await pick([photo, certificate], {}), took = Date.now() - began;
  clearInterval(ticking);
  if (picked === null) throw new Error("nothing");
  const [first, second] = picked;
  if (first === undefined || second === undefined) throw new Error("not all");
  console.log(first.name, first.type, first.size, second.name, second.type, second.base64());
  for (let i = 0; i < LARGE; i++) if (first.bytes[i] !== large[i]) throw new Error("byte " + i);
  if (turns < 2) throw new Error("the program stopped while it read");
  const before = Date.now(), text = first.base64();
  console.log("base64", text.length);
  console.error("read ms", took, "turns", turns, "base64 ms", Date.now() - before);
  console.log((await pick([empty], {}))?.[0]?.size);
  console.log(await codeOf([photo], { maxBytes: LARGE - 1 }), await codeOf([photo], { maxBytes: LARGE }));
  console.log(await codeOf([photo], { accept: [".pfx", ".p12"] }), await codeOf([certificate], { accept: [".pfx", ".p12"] }), await codeOf([certificate], { accept: "images" }));
  console.log(await codeOf([folder + "/gone.png"], {}), await codeOf([folder], {}));
  // Its size is not known before the end.
  const growing = { ...fileAt(NSURL.fileURLWithPath(photo)), size: null };
  try { await pickWith(async () => [growing], { maxBytes: 100000 }, false); } catch (error) { console.log(error instanceof FilePickerError ? error.code : error); }
}

function turn(seconds: number): void { NSRunLoop.currentRunLoop?.runUntilDate(NSDate.dateWithTimeIntervalSinceNow(seconds)); }
async function panel(): Promise<void> {
  // PROHIBITED: this check has no icon and takes no focus.
  NSApplication.sharedApplication.setActivationPolicy(2);
  const pictures = panelOf(filterOf({ accept: "images" }), true), certificates = panelOf(filterOf({ accept: [".pfx", ".p12"] }), false);
  console.log(pictures.allowsMultipleSelection, pictures.allowedContentTypes?.length, certificates.allowsMultipleSelection, certificates.allowedContentTypes?.length);
  const hidden: NSOpenPanel = certificates;
  hidden.alphaValue = 0;
  const answer = pickWith(() => askPanel(hidden), {}, false);
  turn(0.2);
  hidden.cancel(null);
  turn(0.2);
  console.log(await answer);
}

try {
  await files();
  await panel();
  console.log("NATIVE_FILE_PICKER_PANEL_DONE");
} finally { fs.rmSync(folder, { recursive: true, force: true }); }
