/** The classes of Android, from the `android.jar` of the newest SDK installed here. A class is read when it is asked for. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { parseClass, type JavaClass } from "./class-file.ts";

export interface JavaLibrary {
  /** Every class there is, by the name of its file: `android/content/ClipData$Item`. */
  names: ReadonlySet<string>;
  read(name: string): JavaClass | undefined;
}

const DIRECTORY_END = 0x06054b50, DIRECTORY_ENTRY = 0x02014b50;

/** A `.jar` is a zip file: its directory, at the end, says where each class is. */
export function readJar(path: string): JavaLibrary {
  const file = readFileSync(path);
  let end = file.length - 22;
  while (end >= 0 && file.readUInt32LE(end) !== DIRECTORY_END) end -= 1;
  if (end < 0) throw new Error(`${path} is not a jar`);
  const places = new Map<string, { at: number; size: number; packed: boolean }>();
  for (let count = file.readUInt16LE(end + 10), at = file.readUInt32LE(end + 16); count > 0; count -= 1) {
    if (file.readUInt32LE(at) !== DIRECTORY_ENTRY) throw new Error(`${path} has a damaged directory`);
    const name = file.toString("utf8", at + 46, at + 46 + file.readUInt16LE(at + 28));
    if (name.endsWith(".class")) places.set(name.slice(0, -6), { at: file.readUInt32LE(at + 42), size: file.readUInt32LE(at + 20), packed: file.readUInt16LE(at + 10) !== 0 });
    at += 46 + file.readUInt16LE(at + 28) + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
  }
  const known = new Map<string, JavaClass>();
  return {
    names: new Set(places.keys()),
    read(name) {
      const before = known.get(name), place = places.get(name);
      if (before !== undefined || place === undefined) return before;
      const from = place.at + 30 + file.readUInt16LE(place.at + 26) + file.readUInt16LE(place.at + 28), bytes = file.subarray(from, from + place.size);
      const made = parseClass(place.packed ? inflateRawSync(bytes) : bytes);
      known.set(name, made);
      return made;
    },
  };
}

function sdkRoot(): string {
  const places = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), "Library/Android/sdk"), join(homedir(), "Android/Sdk")];
  const root = places.find((one): one is string => one !== undefined && existsSync(join(one, "platforms")));
  if (root === undefined) throw new Error("android: there is no Android SDK here; install it, or say where it is in ANDROID_HOME");
  return root;
}

/** The classes of both. */
export function joinLibraries(first: JavaLibrary, second: JavaLibrary): JavaLibrary {
  return { names: new Set([...first.names, ...second.names]), read: (name) => first.read(name) ?? second.read(name) };
}

/** The jar of the newest platform. */
export function androidJar(): string {
  const platforms = join(sdkRoot(), "platforms"), level = (name: string): number => Number(name.slice("android-".length));
  const newest = readdirSync(platforms).filter((name) => level(name) > 0 && existsSync(join(platforms, name, "android.jar"))).sort((a, b) => level(b) - level(a))[0];
  if (newest === undefined) throw new Error(`android: ${platforms} has no platform; install one with the SDK manager`);
  return join(platforms, newest, "android.jar");
}

let library: JavaLibrary | undefined;
export function androidSdk(): JavaLibrary { return library ??= readJar(androidJar()); }
