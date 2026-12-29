/** O app com o lancador (`documentation/reference/APP_UPDATES.md`). No Windows `<Nome>.exe` e o lancador, e o app vai inteiro para `app/`, com `version.json`. No
 * Android o lancador e a biblioteca que a Activity carrega, e o app e outra, `libversion.so`; o que se publica sai do APK. */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { inflateRawSync } from "node:zlib";
import { createToolchain } from "@meedwire/ts-native-module-kit/toolchain";
import { linkWindowsLibrary } from "@meedwire/ts-native-module-kit/windows";
import type { Shipped } from "@meedwire/native-updates/launch";
import type { VersionFile } from "@meedwire/native-updates/orders";
import { hostOf, packedIn, startOf, versionPath } from "@meedwire/native-updates/packed";
import { compatibilityOf, platformOf } from "@meedwire/native-updates/platform";

/** O que diz qual versao e nao faz parte dela. */
const ABOUT = ["version.json", "files.json"];

export const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** Os arquivos de uma versao, em ordem: a mesma pasta da sempre a mesma lista. */
export function filesOf(folder: string): VersionFile[] {
  const paths = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).replaceAll("\\", "/")).filter((path) => !ABOUT.includes(path)).sort();
  return paths.map((path) => {
    const bytes = readFileSync(join(folder, path));
    return { path, sha256: sha256(bytes), size: bytes.length, ...(path.endsWith(".exe") ? { executable: true } : {}) };
  });
}

export interface LauncherBuild { name: string; id: string; number: string; about: string; work: string }

export function putLauncher(folder: string, { name, id, number, about, work }: LauncherBuild): { release: string } {
  const inside = join(work, "app-inside"), app = join(folder, "app");
  rmSync(inside, { recursive: true, force: true });
  renameSync(folder, inside);
  mkdirSync(folder);
  renameSync(inside, app);
  const files = filesOf(app), release = sha256(new TextEncoder().encode(JSON.stringify([id, number, files]))).slice(0, 16);
  // A ordem das versoes e a de quando foram feitas, a do instalador tambem: a mais nova ganha, venha de onde vier.
  const shipped: Shipped = { id, program: name + ".exe", number, version: { release, sequence: Math.floor(Date.now() / 1000), folder: "", reversible: true } };
  writeFileSync(join(app, "version.json"), JSON.stringify(shipped));
  writeFileSync(join(app, "files.json"), JSON.stringify(files));
  const program = linkWindowsLibrary(createToolchain(work), {
    entry: createRequire(import.meta.url).resolve("@meedwire/native-updates/launcher"), name, shared: false, outputDirectory: ".", optimize: "O2", window: true, sources: [about],
  });
  renameSync(program, join(folder, name + ".exe"));
  return { release };
}

/** Para que serve uma versao; fica ao lado dela, para quem publica. */
export interface Fit { readonly platform: string; readonly compatibility: string }
export const FIT = "fit.json";

export interface AndroidLauncher { readonly shipped: Shipped; readonly assembly: string }
/** Antes do APK: o lancador leva dentro dele qual versao o instalador traz. O nome dela nao depende do que o Gradle vai fazer. */
export function makeAndroidLauncher({ id, number, work }: { id: string; number: string; work: string }): AndroidLauncher {
  const sequence = Math.floor(Date.now() / 1000), release = sha256(new TextEncoder().encode(JSON.stringify([id, number, sequence]))).slice(0, 16);
  const shipped: Shipped = { id, program: "", number, version: { release, sequence, folder: "", reversible: true } }, folder = join(work, "launcher");
  mkdirSync(folder, { recursive: true });
  const from = relative(folder, createRequire(import.meta.url).resolve("@meedwire/native-updates/launcher-android")).replaceAll("\\", "/");
  writeFileSync(join(folder, "launcher.ts"), `import { shipping } from "${from.startsWith(".") ? from : "./" + from}";\n\nshipping(${JSON.stringify(shipped)});\n`);
  const { assembly } = createToolchain(folder).compile({
    entry: "launcher.ts", out: "launcher.s", artifact: "shared", platform: "android", arch: "arm64", link: false, exportPrefixes: ["JNI_"], optimize: "O2",
  });
  return { shipped, assembly };
}

/** Os arquivos da versao que esta num APK, como `ts-native update publish` os le. */
export function unpackVersion(apk: string, folder: string, shipped: Shipped): void {
  const bytes = readFileSync(apk), read = (at: number, length: number): Uint8Array => bytes.subarray(at, at + length), app = join(folder, "app");
  const all = packedIn(bytes.length, read);
  rmSync(folder, { recursive: true, force: true });
  for (const one of all) {
    const path = versionPath(one.path);
    if (path === "") continue;
    const inside = read(startOf(one, read), one.taken);
    mkdirSync(join(app, path, ".."), { recursive: true });
    writeFileSync(join(app, path), one.stored ? inside : inflateRawSync(inside));
  }
  const platform = platformOf("android", "arm64"), fit: Fit = { platform, compatibility: compatibilityOf(platform, hostOf(all)) };
  writeFileSync(join(app, "version.json"), JSON.stringify(shipped));
  writeFileSync(join(app, "files.json"), JSON.stringify(filesOf(app)));
  writeFileSync(join(folder, FIT), JSON.stringify(fit));
}
