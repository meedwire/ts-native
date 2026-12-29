// The app file of Android, made by the `zip` of the system: what is stored is read in its place, and a difference is applied over it.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { makeDelta } from "./delta-make.ts";
import { firstState, type Installed } from "./device.ts";
import { copyFile, folderDisk, listInstalled, patchFile } from "./disk.ts";
import { hostOf } from "./packed.ts";
import { listPacked, openSource } from "./packed-file.ts";

const root = mkdtempSync(join(tmpdir(), "packed-")), inside = join(root, "inside"), apk = join(root, "base.apk") + "!";
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const library = new Uint8Array(700_000).map((_, at) => (at * 7919) >>> 5), picture = new Uint8Array([1, 2, 3, 4, 5]);

function put(path: string, bytes: Uint8Array | string): void {
  mkdirSync(join(inside, path, ".."), { recursive: true });
  writeFileSync(join(inside, path), bytes);
}
function pack(name: string, permissions: string): string {
  put("assets/ts-native-host.txt", permissions);
  execFileSync("zip", ["-q", "-r", "-n", ".so:.png", join(root, name), "."], { cwd: inside });
  return join(root, name) + "!";
}

beforeAll(() => {
  put("lib/arm64-v8a/libversion.so", library);
  put("lib/arm64-v8a/libapp.so", "the launcher");
  put("assets/assets/logo.png", picture);
  put("assets/assets/long.txt", "a".repeat(5000));
  put("classes.dex", "java ".repeat(50));
  pack("base.apk", "camera");
});
afterAll(() => { rmSync(root, { recursive: true, force: true }); });

describe("the installed app file", () => {
  test("gives the files of the version, and leaves out what is compressed and what is not of it", () => {
    const files = listInstalled(apk).sort((a, b) => a.path.localeCompare(b.path));
    expect(files).toEqual([
      { path: "assets/logo.png", sha256: sha(picture), size: 5 }, { path: "libversion.so", sha256: sha(library), size: library.length },
    ]);
  });
  test("a file is copied and patched from its place", () => {
    copyFile(apk + "/assets/logo.png", join(root, "logo.png"));
    expect(new Uint8Array(readFileSync(join(root, "logo.png")))).toEqual(picture);
    const now = library.slice();
    now.set([9, 9, 9, 9], 350_000);
    writeFileSync(join(root, "change"), makeDelta(library, now, (part) => deflateRawSync(part)));
    patchFile(apk + "/libversion.so", join(root, "change"), join(root, "new.so"), now.length);
    expect(sha(readFileSync(join(root, "new.so")))).toBe(sha(now));
    expect(statSync(join(root, "change")).size).toBeLessThan(2000);
  });
  test("one that is not there, or is compressed, is refused: the client then downloads it whole", () => {
    expect(() => openSource(apk + "/assets/none.png")).toThrow("does not have");
    expect(() => openSource(apk + "/assets/long.txt")).toThrow("does not have");
    const own = openSource(join(root, "base.apk"));
    closeSync(own.file);
    expect(own.start).toBe(0);
  });
  test("other permissions are another host, and another program is not", () => {
    const before = hostOf(listPacked(apk));
    expect(hostOf(listPacked(pack("other.apk", "camera and microphone")))).not.toBe(before);
    put("lib/arm64-v8a/libversion.so", picture);
    expect(hostOf(listPacked(pack("newer.apk", "camera")))).toBe(before);
  });
  test("the disk of the client reads the installer's version from there, and writes a version that nobody can change", async () => {
    const embedded: Installed = { release: "a", sequence: 1, folder: "", reversible: true }, folder = join(root, "updates"), disk = folderDisk(folder, apk);
    mkdirSync(folder);
    disk.save(firstState("d", embedded, 0));
    expect((await disk.filesOf(embedded)).map(({ path }) => path).sort()).toEqual(["assets/logo.png", "libversion.so"]);
    await disk.copy(disk.pathOf(embedded, "assets/logo.png"), "b.part/assets/logo.png");
    await disk.writeFiles("b.part", [{ path: "assets/logo.png", sha256: sha(picture), size: 5 }]);
    await disk.publish("b.part", "b-2");
    expect(statSync(join(folder, "b-2/assets/logo.png")).mode & 0o222).toBe(0);
    await disk.remove("b-2");
    expect(disk.folders()).toEqual([]);
  });
});
