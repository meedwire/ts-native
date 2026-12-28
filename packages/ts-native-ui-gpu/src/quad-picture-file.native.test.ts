import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { adb, androidDevice, buildAndroidExecutable, runOnDevice } from "../../../scripts/android/native-android-device";
import { pictureCases, pictureFault } from "../tools/picture-cases.ts";

test("Android reads what was downloaded at the size asked, with its alpha and as the photo lies", () => {
  if (process.platform !== "darwin") return;
  let phone: string;
  try {
    phone = androidDevice();
  } catch {
    return;
  }
  const folder = mkdtempSync(join(tmpdir(), "quad-picture-"));
  try {
    // The host links `jnigraphics` for the same reason: its functions are found by name.
    const program = buildAndroidExecutable(resolve(import.meta.dir, "../tools/pictures-android.ts"), join(folder, "quad-picture"), "arm64", ["-landroid", "-Wl,--no-as-needed", "-ljnigraphics"]);
    expect(runOnDevice(phone, program).stdout.trim()).toBe("PICTURE none");
    const faults = pictureCases().map((one) => [one.name, pictureFault(adb(phone, ["shell", `/data/local/tmp/quad-picture ${one.bytes.toString("hex")} ${one.most}`]).stdout, one)]);
    expect(faults.filter((fault) => fault[1] !== "")).toEqual([]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);
