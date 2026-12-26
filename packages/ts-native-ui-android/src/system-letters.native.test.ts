import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { androidDevice } from "../../../scripts/android/native-android-device";

test("the letters that Android lends are as wide as they are drawn, on a device on adb", () => {
  let phone: string;
  try {
    phone = androidDevice();
  } catch {
    return;
  }
  const ran = Bun.spawnSync(["bun", "scripts/android/run-on-art.ts", "fixtures/checks/ts-native-ui/ts_native_ui_android_system_letters.ts", `--serial=${phone}`], {
    // A scene that is drawn in memory: there is no app to open.
    cwd: resolve(import.meta.dir, "../../.."), env: { ...process.env, NTSC_ALLOW_NO_PROVIDER: "1" },
  });
  expect(ran.stdout.toString() + ran.stderr.toString()).toContain("TS_NATIVE_UI_ANDROID_SYSTEM_LETTERS_DONE");
}, 600000);
