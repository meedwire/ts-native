// One picture through a reader of the system: how large it is, how large it was decoded, and the color in the middle of each quarter.
import "native:string";
import { console } from "native:console";
import { mem } from "native:mem";
import type { PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";

const digit = (code: number): number => code >= 97 ? code - 87 : code - 48;
export function bytesOf(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = digit(hex.charCodeAt(i * 2)) * 16 + digit(hex.charCodeAt(i * 2 + 1));
  return bytes;
}
// STATE says when the thread of the picture is done.
export function sayPicture(file: PictureFile | undefined, state: (file: PictureFile) => number, close: (file: PictureFile) => void): void {
  if (file === undefined) {
    console.log("PICTURE none");
    return;
  }
  let now = 0;
  for (let turns = 0; (now === 0 || now === 2) && turns < 2000000000; turns++) now = state(file); // The thread is at it.
  if (file.width === 0) {
    console.log("PICTURE none");
    return;
  }
  let line = "PICTURE " + file.width + "x" + file.height + " " + file.across + "x" + file.down + " state " + now;
  for (let quarter = 0; quarter < 4; quarter++) {
    const x = Math.floor(file.across * (quarter % 2 === 0 ? 0.25 : 0.75)), y = Math.floor(file.down * (quarter < 2 ? 0.25 : 0.75)), at = (y * file.across + x) * 4;
    line += " " + mem.readU8(file.address, at) + "," + mem.readU8(file.address, at + 1) + "," + mem.readU8(file.address, at + 2) + "," + mem.readU8(file.address, at + 3);
  }
  console.log(line);
  close(file);
}
