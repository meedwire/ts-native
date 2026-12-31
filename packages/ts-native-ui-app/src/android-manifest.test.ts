// The AndroidManifest.xml of an app, as Gradle leaves it in the APK. No app is compiled: Gradle takes one that is ready (`program`).
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ANDROID_PERMISSIONS } from "./android-permissions.ts";
import { androidSdk, runAndroidHost, type AndroidPermission } from "./hosts.ts";

const root = mkdtempSync(join(tmpdir(), "ts-native-android-manifest-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function manifestOf(name: string, asked: AndroidPermission[] | undefined, needed: string[] | undefined): string {
  const folder = join(root, name), out = join(folder, "out"), program = join(folder, "app.so.s"), entry = join(folder, "ui.tsx");
  mkdirSync(folder, { recursive: true });
  writeFileSync(entry, "");
  writeFileSync(program, "");
  writeFileSync(join(folder, "app.so.link.json"), JSON.stringify({ androidPermissions: needed }));
  runAndroidHost({ entry, out, name, id: `com.example.${name}`, program, ...(asked ? { android: { permissions: asked } } : {}) }, [":app:processReleaseMainManifest"]);
  return readFileSync(join(out, "app/intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml"), "utf8");
}
const permissions = (manifest: string): string[] => [...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].flatMap(([, name]) => name?.startsWith("com.example.") ? [] : name ?? []);

test.skipIf(Bun.which("gradle") === null || !existsSync(androidSdk()))("an app has the permissions its project asks for and the ones its program needs, once each, and no other", () => {
  expect(permissions(manifestOf("none", undefined, []))).toEqual([]);
  expect(permissions(manifestOf("network", undefined, ["android.permission.INTERNET"]))).toEqual(["android.permission.INTERNET"]);
  expect(permissions(manifestOf("both", ["android.permission.INTERNET", "android.permission.CAMERA"], ["android.permission.INTERNET"])))
    .toEqual(["android.permission.CAMERA", "android.permission.INTERNET"]);
}, 300_000);

// The page is one for the process: a second Activity over the first takes its surface away, and the app stops where it was.
test.skipIf(Bun.which("gradle") === null || !existsSync(androidSdk()))("a link or a notification goes to the Activity that is open, and does not make another", () => {
  expect(manifestOf("one", undefined, [])).toMatch(/<activity[^>]*android:launchMode="singleTask"/);
}, 300_000);

const jar = join(androidSdk(), "platforms/android-35/android.jar");
test.skipIf(!existsSync(jar) || Bun.which("javap") === null)("the names it accepts are the ones of the SDK the host is built for", () => {
  const { stdout } = Bun.spawnSync(["javap", "-constants", "-cp", jar, "android.Manifest$permission"]);
  expect([...stdout.toString().matchAll(/ = "([^"]+)"/g)].flatMap(([, name]) => name ?? []).sort()).toEqual([...ANDROID_PERMISSIONS]);
});
