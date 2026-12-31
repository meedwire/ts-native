// Opens an app of examples/ or of fixtures/screens/ in a window.
//   bun run scripts/run-example.ts --example=ts-native-ui-example                        in a window of macOS
//   bun run scripts/run-example.ts --example=app de pedidos --shot=a.png --size=400x800 --scale=2 -- "click 40 60" "wait 300"
//   ANDROID_SERIAL=... bun run scripts/run-example.ts --example=app de pedidos --platform=android --release
//   bun run scripts/run-example.ts --example=ts-native-ui-example --platform=windows     leaves a folder to take to the PC
//   bun run scripts/run-example.ts --example=threads --platform=ios                       in the simulator; --device: what a phone takes, not signed
// --entry=<file>      left out: ui.tsx
// --opt-level=O0|O1|O2 and --abi=armeabi-v7a (left out: O2, arm64-v8a)
// --out=<folder>      left out: artifacts/<example>/<platform>      --name, --id  what the system calls the app
// The name, the id and the icon come from `ts-native.json` in the folder of the example, the same file of any project; with none, from the folder.
// --no-launch         only builds
// --live              stays, and brings to the open app each file that is saved (documentation/reference/HOT_RELOAD.md): macOS, Android and the simulator of iOS
// What is done for each system is in packages/ts-native-ui-app/src/hosts.ts, the same that `ts-native build|run` uses.
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { androidActivity, androidHost, buildAndroidApp, buildIosApp, buildMacApp, buildWindowsApp, developAndroidApp, developIosApp, developMacApp, openAndroidApp, openIosApp, openMacApp, shootMacApp, type OptLevel } from "../packages/ts-native-ui-app/src/hosts.ts";
import { iconFor, MANIFEST_FILE, parsePlatform, readManifest } from "../packages/ts-native/src/project.ts";
import { appFolder } from "./lib/app-folder.ts";
import { compileCommand, remoteWanted } from "./lib/compile-cmd.ts";

const text = { type: "string" } as const, flag = { type: "boolean" } as const;
const { values, positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: {
  example: text, platform: text, entry: text, "opt-level": text, abi: text, out: text, name: text, id: text, shot: text, size: text, scale: text, release: flag, device: flag, "no-launch": flag, live: flag, remote: flag,
} });
const root = resolve(import.meta.dir, ".."), example = values.example ?? stop("--example=<a folder of examples/ or of fixtures/screens/>"), folder = appFolder(example), platform = values.platform ?? "macos";
const found = [values.entry ?? "ui.tsx", "main.tsx"].find((name) => existsSync(resolve(folder, name))) ?? stop(`an entry in ${relative(root, folder)}`);
const about = existsSync(resolve(folder, MANIFEST_FILE)) ? readManifest(folder) : undefined;
const out = resolve(values.out ?? `artifacts/${example}/${platform}`), id = values.id ?? about?.id ?? `dev.nativets.example.${example.replace(/\W/g, "").toLowerCase()}`;
const icon = about && iconFor(about, parsePlatform(platform));
const app = { entry: resolve(folder, found), out, name: values.name ?? about?.title ?? example, id, opt: oneOf(values["opt-level"], ["O2", "O1", "O0"]) satisfies OptLevel, ...(icon ? { icon: resolve(folder, icon) } : {}), ...(about?.android ? { android: about.android } : {}), ...(remoteWanted() ? { compileWith: compileCommand() } : {}) };

if (values.live) {
  if (platform !== "macos" && platform !== "android" && platform !== "ios") stop("--platform=macos|android|ios with --live");
  await (platform === "macos" ? developMacApp : platform === "ios" ? developIosApp : developAndroidApp)({ ...app, out: `${out}-dev`, id: `${id}.dev`, name: `${app.name} dev` }, folder);
} else if (platform === "macos") {
  const bundle = buildMacApp(app), [width = 1280, height = 832] = (values.size ?? "").split("x").filter((part) => part !== "").map(Number);
  if (values.shot !== undefined) shootMacApp(bundle, resolve(values.shot), width, height, Number(values.scale ?? "1"), positionals);
  else if (!values["no-launch"]) openMacApp(bundle);
  console.log(values.shot ?? relative(root, bundle));
} else if (platform === "android") {
  const apk = buildAndroidApp({ ...app, abi: oneOf(values.abi, ["arm64-v8a", "armeabi-v7a"]), release: values.release ?? false });
  if (!values["no-launch"]) openAndroidApp(apk, id, androidActivity(androidHost()));
  console.log(relative(root, apk));
} else if (platform === "windows") console.log(relative(root, buildWindowsApp(app)));
else if (platform === "ios") {
  const bundle = buildIosApp({ ...app, device: values.device ?? false });
  if (!values["no-launch"] && !values.device) openIosApp(bundle, id);
  console.log(relative(root, bundle));
} else stop("--platform=macos|windows|android|ios");

function oneOf<const T extends string>(given: string | undefined, allowed: readonly [T, ...T[]]): T {
  return given === undefined ? allowed[0] : allowed.find((one) => one === given) ?? stop(allowed.join("|"));
}
function stop(what: string): never { throw new Error(`needs ${what} (see the top of scripts/run-example.ts)`); }
