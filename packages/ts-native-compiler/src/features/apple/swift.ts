/**
 * The `.swift` files that a program imports. The compiler of Swift makes the object that goes in the program, and a header with
 * what the files show with `@objc`, which is read like the one of a framework.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { keep, kept, scratchFolder } from "../../pipeline/cache-root.ts";
import { parseHeader, type AppleIndex, type AppleSdk } from "./sdk.ts";

export interface SwiftCode {
  index: AppleIndex;
  /** The frameworks whose types it shows. */
  frameworks: string[];
  /** What the program is linked with. */
  link: string[];
}
/** The oldest macOS where an app opens: the one of its host. */
export const OLDEST_MACOS = "14.0";

/** The files are one module, so that one may use what is in another. */
export function readSwift(params: { sdk: AppleSdk; files: readonly string[]; arch: string; iosDeploymentTarget: string }): SwiftCode {
  const { sdk, files, arch } = params;
  const target = sdk.name === "macosx" ? `${arch}-apple-macosx${OLDEST_MACOS}` : `${arch}-apple-ios${params.iosDeploymentTarget}${sdk.name === "iphonesimulator" ? "-simulator" : ""}`;
  const tool = (name: string): string => spawnSync("xcrun", ["--sdk", sdk.name, "--find", name], { encoding: "utf8" }).stdout.trim();
  const swiftc = tool("swiftc"), hash = createHash("sha256").update([swiftc, sdk.version, target].join("\n"));
  for (const file of files) hash.update(`\n${file}\n`).update(readFileSync(file));
  const key = hash.digest("hex").slice(0, 16), place = kept("swift", key), object = join(place, "code.o"), header = join(place, "code.h");
  if (!existsSync(place)) {
    const mine = scratchFolder("swift");
    // The name goes in the one of each class: two libraries of one app must not have the same.
    const made = spawnSync(swiftc, ["-parse-as-library", "-wmo", "-O", "-swift-version", "5", "-module-name", `Native_${key.slice(0, 8)}`, "-target", target, "-sdk", sdk.path,
      "-emit-object", "-o", join(mine, "code.o"), "-emit-objc-header", "-emit-objc-header-path", join(mine, "code.h"), ...files], { encoding: "utf8" });
    if (made.status !== 0) throw new Error(`apple: the Swift does not compile\n${made.stderr || made.stdout}`.trimEnd());
    keep(mine, place);
  }
  const text = readFileSync(header, "utf8");
  const index = parseHeader(sdk, "the Swift of the program", `#import "${header}"`, ["-fmodules"], (from) => from.endsWith("/code.h") ? "" : "of the system");
  for (const [, runtimeName, kind, name] of text.matchAll(/^SWIFT_(?:CLASS|PROTOCOL)\("([^"]+)"\)[^@]*@(interface|protocol) (\w+)/gm)) {
    const known = name === undefined ? undefined : (kind === "interface" ? index.classes : index.protocols)[name];
    if (known !== undefined) known.runtimeName = runtimeName;
  }
  // The header does not say from which file each thing came: it is of the one that writes its name.
  const sources = files.map((file) => ({ file, text: readFileSync(file, "utf8") }));
  const fileOf = (name: string): string => sources.find((one) => new RegExp(`\\b(?:class|protocol)\\s+${name}\\b|@objc\\(${name}\\)`).test(one.text))?.file ?? "";
  for (const one of [...Object.values(index.classes), ...Object.values(index.protocols)]) one.framework = fileOf(one.name);
  for (const [name, one] of Object.entries(index.constants)) one.framework = sources.find((source) => enumOf(source.text, name))?.file ?? "";
  return {
    index,
    frameworks: ["Foundation", ...[...text.matchAll(/^@import (\w+);/gm)].map((one) => one[1] ?? "")].filter((name, at, all) => all.indexOf(name) === at && existsSync(join(sdk.path, "System/Library/Frameworks", `${name}.framework/Headers/${name}.h`))),
    link: [object, `-L${join(sdk.path, "usr/lib/swift")}`, `-L${join(swiftc, "../../lib/swift", sdk.name)}`],
  };
}

/** `KindLow` of the header is `low` in `@objc enum Kind`. */
function enumOf(source: string, constant: string): boolean {
  return [...source.matchAll(/\benum\s+(\w+)/g)].some(([, name]) => name !== undefined && constant.startsWith(name) && constant.length > name.length);
}
