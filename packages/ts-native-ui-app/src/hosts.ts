// Puts an app in a window: from the `.tsx` of the app to what the system opens. One function by system, and they share what an app is.
//   macOS    the library of the app and `ts-native-ui-macos/host/main.swift`, in a bundle
//   Windows  one program (`ts-native-ui-windows/src/window.ts` is inside of it) and a folder of resources
//   Android  the Gradle project `ts-native-ui-android/host`
//   iOS      one program (`ts-native-ui-ios/src/window.ts` is inside of it), in a bundle with the resources
// `ts-native build|run` and `scripts/run-example.ts` use it. `ts-native eject` gives a project its own copy of a host, passed here as `host`.
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { AndroidSettings } from "./android-permissions.ts";
import { checkScheme, plistUrlTypes } from "./app-links.ts";
import { versionNumbers } from "./icon.ts";
import { createToolchain } from "@meedwire/ts-native-module-kit/toolchain";
import { linkWindowsLibrary } from "@meedwire/ts-native-module-kit/windows";
import { forDevelopment, type KeptApp } from "./live/kept.ts";
import { LiveServer, type LivePlace } from "./live/server.ts";
import { fileOf } from "./packages.ts";
import { keep, kept, removeScratch, scratchFolder } from "@meedwire/ts-native-compiler/cache";
import { buildKey, currentRecord, depsIn, digestOf, filesIn, forgetRecord, madeOf, seenNow, traceBuild, writeRecord } from "@meedwire/ts-native-compiler/reuse";

export { isAndroidPermission, likelyPermission, type AndroidPermission, type AndroidSettings } from "./android-permissions.ts";
export type OptLevel = "O0" | "O1" | "O2";

export interface MacSettings {
  // The app has no window of its own: it is an icon of the menu bar (a name of SF Symbols) with the page in a panel under it.
  menuBar?: { symbol: string; width: number; height: number };
  // Who signs the app, as `codesign --sign` takes it. Left out, nobody ("-"): what the system gives to an app by its signature (the
  // keychain, permissions) is asked again after each build.
  sign?: string;
}
export interface AppBuild {
  // The `.tsx` whose folder is the one of the app.
  entry: string;
  out: string;
  // Under the icon and in the names of files; the id is what a system knows the app by.
  name: string;
  id: string;
  opt?: OptLevel;
  // "1.0.0" when left out.
  version?: string;
  // A PNG, square: `icon.ts` makes what each system wants of it.
  icon?: string;
  // The folder of the host, when it is not the one of the engine.
  host?: string;
  mac?: MacSettings;
  android?: AndroidSettings;
  // The addresses of the app are `<scheme>://...`: the system opens the app for them.
  scheme?: string;
  // What compiles, in the place of the compiler this package came with.
  compileWith?: string[];
}
export interface AndroidBuild extends AppBuild { abi?: "arm64-v8a" | "armeabi-v7a"; release?: boolean;
  // The assembly of the app, when it was compiled before.
  program?: string;
  // And the one of the launcher, in an app with updates.
  launcher?: string }

const COMPILER = fileOf("@meedwire/ts-native-compiler", "src/cli.ts");
export const macHost = (): string => fileOf("@meedwire/ts-native-ui-macos", "host");
export const androidHost = (): string => fileOf("@meedwire/ts-native-ui-android", "host");
// What a copy of the Android host needs to build with no `ts-native`: the compiler.
export const androidTools = (): { ntuiCompiler: string } => ({ ntuiCompiler: COMPILER });
export const fileName = (name: string): string => name.replace(/[^\w.-]+/g, "-");

// The pictures a window reads while it runs. `src` of a picture is from the folder of the app, and only `assets` goes with it.
function putResources(app: AppBuild, pictures: string): void {
  const folder = dirname(app.entry);
  for (const at of [folder, join(folder, "app")]) if (existsSync(join(at, "assets"))) cpSync(join(at, "assets"), join(pictures, "assets"), { recursive: true });
}

// What makes the library that `putMacApp` puts in a bundle.
export const macCompile = (app: AppBuild): string[] => ["-o", join(app.out, "app.dylib"), "--artifact=shared", "--platform=darwin", "--module=NativeApp", "-" + (app.opt ?? "O2")];
const macLibrary = (app: AppBuild): string[] => ["app.dylib", "NativeApp.swiftmodule"].map((name) => join(app.out, name));
const macBundle = (app: AppBuild): string => join(app.out, fileName(app.name) + ".app");
// What was made and out of what (`ts-native-compiler/reuse`): each step below is not done again while all of it is the same.
const keptIn = (app: AppBuild): string => join(app.out, ".kept");
// Where there is no terminal the compiler says a line for each step only to who asks: this output is read by a person.
const saysSteps = (): Record<string, string> => ({ NTSC_PROGRESS: process.env.NTSC_PROGRESS ?? "lines" });
// Compiles, unless what it made the last time is of the same files.
function compileApp(app: AppBuild, asked: string[], made: string[]): void {
  mkdirSync(app.out, { recursive: true });
  const folder = dirname(app.entry);
  if (app.compileWith !== undefined) {
    const [command = "bun", ...rest] = app.compileWith;
    return runTool(command, [...rest, ...asked], folder, saysSteps());
  }
  const record = join(keptIn(app), "library.json"), key = buildKey([COMPILER, ...asked], forDevelopment);
  if (currentRecord(record, key) !== undefined) return console.log("[ts-native] nada mudou desde a ultima compilacao: a biblioteca do app e a mesma");
  forgetRecord(record);
  const tracer = traceBuild(join(keptIn(app), "trace.json"), folder);
  runTool("bun", [...tracer.bun, COMPILER, "compile", ...asked], folder, { ...tracer.env, ...saysSteps() });
  const seen = tracer.seen(app.out);
  if (seen !== undefined) writeRecord(record, { version: 1, key, deps: seen, made: madeOf(made), notes: {} });
}
export function buildMacApp(app: AppBuild): string {
  compileApp(app, [app.entry, ...macCompile(app)], macLibrary(app));
  return putMacApp(app);
}
// What goes in the bundle besides the library.
const bundleParts = (app: AppBuild): string[] => {
  const folder = dirname(app.entry), pictures = [folder, join(folder, "app")].map((at) => join(at, "assets"));
  return [import.meta.path, join(import.meta.dir, "icon.ts"), join(import.meta.dir, "app-links.ts"), ...pictures, ...app.icon === undefined ? [] : [app.icon]].flatMap(depsIn);
};
const macParts = (app: AppBuild): string[] => [...depsIn(join(app.host ?? macHost(), "main.swift")), ...bundleParts(app)];
const macAsked = ({ name, id, version, icon, mac, host, scheme }: AppBuild): unknown => [name, id, version, icon, mac, host, scheme];
export function putMacApp(app: AppBuild): string {
  const bundle = macBundle(app), record = join(keptIn(app), "bundle.json"), key = buildKey([bundle, macAsked(app)]);
  if (currentRecord(record, key) !== undefined) return bundle;
  forgetRecord(record);
  const deps = seenNow([...macParts(app), ...macLibrary(app).map((file) => `f:${file}`)]);
  makeMacApp(app, bundle);
  writeRecord(record, { version: 1, key, deps, made: madeOf(filesIn(bundle)), notes: {} });
  return bundle;
}
// The program that has the window. It knows the library by what that one exports, so the apps that export the same have the same one, whoever they are.
function macProgram(app: AppBuild, library: string): string {
  const source = join(app.host ?? macHost(), "main.swift"), module = join(app.out, "NativeApp.build");
  const flags = ["swiftc", "-O", "-swift-version", "5", "-target", `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos14.0`];
  const said = [source, ...["NativeApp.swift", "NativeAppCode.h", "made-by"].map((name) => join(module, name))].map((file) => readFileSync(file, "utf8"));
  // What opens the app with no window is only in the program of who asks for it: the module says it by the function that only that app exports.
  if (said[1]!.includes("ntui_host_unseen")) flags.push("-D", "NATIVE_BACKGROUND");
  const place = kept("mac-host", digestOf([buildKey(flags, forDevelopment), ...said].join("\0")));
  if (existsSync(place)) return place;
  const work = scratchFolder("mac-host"), made = join(work, "app");
  try {
    runTool("xcrun", [...flags, "-I", app.out, source, library, "-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks", "-o", made], app.out);
    keep(made, place);
  } finally { removeScratch(work); }
  return place;
}
function makeMacApp(app: AppBuild, bundle: string): void {
  const inside = (path: string): string => join(bundle, "Contents", path), library = join(app.out, "app.dylib");
  // What an app of before had there is not of this one.
  rmSync(inside("Resources"), { recursive: true, force: true });
  for (const part of ["MacOS", "Frameworks", "Resources"]) mkdirSync(inside(part), { recursive: true });
  copyFileSync(library, inside("Frameworks/app.dylib"));
  copyFileSync(macProgram(app, library), inside("MacOS/app"));
  putResources(app, inside("Resources/app-assets"));
  if (app.icon !== undefined) makeIcon(app, "macos", inside("Resources/icon.icns"));
  const bar = app.mac?.menuBar;
  writeFileSync(inside("Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>app</string>
<key>CFBundleIdentifier</key><string>${app.id}</string>
<key>CFBundleName</key><string>${escapeXml(app.name)}</string>
<key>CFBundleShortVersionString</key><string>${escapeXml(versionOf(app))}</string>
<key>CFBundleVersion</key><string>${versionNumbers(versionOf(app)).join(".")}</string>
${app.icon === undefined ? "" : "<key>CFBundleIconFile</key><string>icon</string>\n"}<key>CFBundlePackageType</key><string>APPL</string>
<key>NSHighResolutionCapable</key><true/>
${plistUrlTypes(app.id, app.scheme)}${bar ? `<key>LSUIElement</key><true/>
<key>NtuiMenuBar</key><dict><key>Symbol</key><string>${escapeXml(bar.symbol)}</string><key>Width</key><real>${bar.width}</real><key>Height</key><real>${bar.height}</real></dict>
` : ""}</dict></plist>
`);
  runTool("codesign", ["--force", "--deep", "--sign", app.mac?.sign ?? "-", bundle], app.out);
}
// Draws the app with no window and writes a picture. `steps` is what a person does before it ("click 100 40", "wait 300": see main.swift).
export function shootMacApp(bundle: string, png: string, width: number, height: number, scale = 1, steps: string[] = []): void {
  mkdirSync(dirname(png), { recursive: true });
  runTool(join(bundle, "Contents/MacOS/app"), ["--shot", png, String(width), String(height), String(scale), ...steps], dirname(bundle));
}
export function openMacApp(bundle: string): void {
  spawnSync("pkill", ["-f", join(bundle, "Contents/MacOS/app")]);
  runTool("open", ["-n", bundle], dirname(bundle));
}

// An app that changes while it runs (`live/server.ts`), until the process ends.
export function macPlace(app: AppBuild, root: string, open: (bundle: string) => void): LivePlace {
  const bundle = macBundle(app), kept: KeptApp = {
    folder: keptIn(app), asked: macAsked(app), bundle, parts: () => macParts(app), library: macLibrary(app), open: () => open(bundle),
  };
  return { entry: app.entry, root, platform: "darwin", compile: macCompile({ ...app, opt: "O0" }), open: () => open(putMacApp(app)), kept };
}
export async function developMacApp(app: AppBuild, root: string, open: (bundle: string) => void = openMacApp): Promise<LiveServer> {
  mkdirSync(app.out, { recursive: true });
  const server = new LiveServer(macPlace(app, root, open));
  await server.start();
  return server;
}
// The same in a phone: the port of the server is taken to it by the cable, and nothing of this goes by the network.
export async function developAndroidApp(app: AppBuild, root: string, device = androidDevice()): Promise<LiveServer> {
  mkdirSync(app.out, { recursive: true });
  const host = app.host ?? androidHost(), program = join(app.out, "app.so.s");
  const server = new LiveServer({
    entry: app.entry, root, platform: "android", compile: ["-o", join(app.out, "app.so"), "--artifact=shared", "--platform=android", "--arch=arm64", "-O0"],
    env: { NTUI_ANDROID_JAVA_ROOT: join(host, "app/src/main/java") },
    open: (port) => {
      const apk = buildAndroidApp({ ...app, opt: "O0", program });
      runTool("adb", ["-s", device, "reverse", `tcp:${port}`, `tcp:${port}`], app.out);
      openAndroidApp(apk, app.id, androidActivity(host), device);
    },
  });
  await server.start();
  return server;
}

// For the simulator; `device` makes what a phone takes, which opens there only after somebody signs it.
export interface IosBuild extends AppBuild { device?: boolean; live?: boolean }
const iosTarget = (app: IosBuild): string[] => [`--platform=${app.device ? "ios" : "ios-simulator"}`, "--arch=arm64"];
// `UIApplicationMain` never comes back, so the program is the library of the app with its `main` as the entry.
export const iosCompile = (app: IosBuild): string[] => ["-o", join(app.out, "app"), "--artifact=shared", "--no-link", ...iosTarget(app), "-" + (app.opt ?? "O2")];
export function buildIosApp(app: IosBuild): string {
  if (process.platform !== "darwin") throw new Error("o app de iOS se constroi num Mac com o Xcode");
  const assembly = join(app.out, "app.s");
  compileApp(app, [app.entry, ...iosCompile(app)], [assembly]);
  return putIosApp(app, assembly);
}
const iosBundle = (app: AppBuild): string => join(app.out, fileName(app.name) + ".app");
export function putIosApp(app: IosBuild, assembly: string): string {
  const bundle = iosBundle(app);
  rmSync(bundle, { recursive: true, force: true });
  mkdirSync(bundle, { recursive: true });
  runTool("bun", [COMPILER, "link", assembly, "--artifact=executable", ...iosTarget(app), "-" + (app.opt ?? "O2"), ...app.live ? ["--keep-dead"] : [], ...app.device ? [] : [simulatorRights(app)], "-o", join(bundle, "app")], app.out);
  putResources(app, join(bundle, "app-assets"));
  if (app.icon !== undefined) makeIcon(app, "ios", bundle);
  writeFileSync(join(bundle, "Info.plist"), iosPlist(app, plistLists(join(app.out, "app.link.json"))));
  if (!app.device) runTool("codesign", ["--force", "--sign", "-", bundle], app.out);
  return bundle;
}
// Who the app is, for the keychain. A device reads it in the signature; the simulator, in a section of the program, as Xcode leaves it.
function simulatorRights(app: IosBuild): string {
  const file = join(app.out, "app.rights.plist");
  writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>application-identifier</key><string>${app.id}</string></dict></plist>\n`);
  return `--link-flag=-Wl,-sectcreate,__TEXT,__entitlements,${file}`;
}
/** The lists of the Info.plist that the program asks for (`whenExtended` of `native:link`), as the compiler left them beside it. */
function plistLists(file: string): Record<string, string[]> {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { infoPlist?: Record<string, string[]> }).infoPlist ?? {} : {};
}
export const iosPlist = (app: IosBuild, lists: Record<string, string[]> = {}): string => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>app</string>
<key>CFBundleIdentifier</key><string>${app.id}</string>
<key>CFBundleName</key><string>${escapeXml(app.name)}</string>
<key>CFBundleDisplayName</key><string>${escapeXml(app.name)}</string>
<key>CFBundleShortVersionString</key><string>${versionNumbers(versionOf(app)).join(".")}</string>
<key>CFBundleVersion</key><string>${versionNumbers(versionOf(app)).join(".")}</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleSupportedPlatforms</key><array><string>${app.device ? "iPhoneOS" : "iPhoneSimulator"}</string></array>
<key>LSRequiresIPhoneOS</key><true/>
<key>MinimumOSVersion</key><string>${IOS_OLDEST}</string>
<key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array>
<key>UIRequiredDeviceCapabilities</key><array><string>arm64</string><string>metal</string></array>
<key>UILaunchScreen</key><dict/>
<key>UISupportedInterfaceOrientations</key><array>${IOS_TURNS.map((turn) => `<string>UIInterfaceOrientation${turn}</string>`).join("")}</array>
<key>CADisableMinimumFrameDurationOnPhone</key><true/>
<key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/><key>UISceneConfigurations</key><dict><key>UIWindowSceneSessionRoleApplication</key><array><dict><key>UISceneConfigurationName</key><string>main</string></dict></array></dict></dict>
${app.icon === undefined ? "" : `<key>CFBundleIcons</key><dict><key>CFBundlePrimaryIcon</key><dict><key>CFBundleIconFiles</key><array><string>icon60x60</string><string>icon76x76</string><string>icon83.5x83.5</string></array></dict></dict>
<key>CFBundleIcons~ipad</key><dict><key>CFBundlePrimaryIcon</key><dict><key>CFBundleIconFiles</key><array><string>icon60x60</string><string>icon76x76</string><string>icon83.5x83.5</string></array></dict></dict>
`}${Object.entries(lists).map(([key, values]) => `<key>${escapeXml(key)}</key><array>${values.map((one) => `<string>${escapeXml(one.replaceAll("$(PRODUCT_BUNDLE_IDENTIFIER)", app.id))}</string>`).join("")}</array>\n`).join("")}${plistUrlTypes(app.id, app.scheme)}</dict></plist>
`;
// The one the compiler builds for when nobody says another.
const IOS_OLDEST = "15.1", IOS_TURNS = ["Portrait", "PortraitUpsideDown", "LandscapeLeft", "LandscapeRight"];
export function openIosApp(bundle: string, id: string, simulator = iosSimulator()): void {
  const folder = dirname(bundle);
  // Waits for the system of the simulator, and starts it when it is off.
  runTool("xcrun", ["simctl", "bootstatus", simulator, "-b"], folder);
  runTool("open", ["-a", "Simulator", "--args", "-CurrentDeviceUDID", simulator], folder);
  runTool("xcrun", ["simctl", "install", simulator, bundle], folder);
  runTool("xcrun", ["simctl", "launch", "--terminate-running-process", simulator, id], folder);
}
// The simulator is a process of this computer: it reaches the server with nothing between, and reads the file with the key as macOS does.
export function iosPlace(app: AppBuild, root: string, open: (bundle: string) => void): LivePlace {
  const build: IosBuild = { ...app, opt: "O0", live: true }, assembly = join(app.out, "app.s"), bundle = iosBundle(build), kept: KeptApp = {
    folder: keptIn(app), asked: [app.name, app.id, app.version, app.icon, app.scheme], bundle, parts: () => bundleParts(app), library: [assembly], open: () => open(bundle),
  };
  return { entry: app.entry, root, platform: "ios-simulator", compile: iosCompile(build), open: () => open(putIosApp(build, assembly)), kept };
}
export async function developIosApp(app: AppBuild, root: string, simulator = iosSimulator()): Promise<LiveServer> {
  mkdirSync(app.out, { recursive: true });
  const server = new LiveServer(iosPlace(app, root, (bundle) => openIosApp(bundle, app.id, simulator)));
  await server.start();
  return server;
}
// The one of `IOS_SIMULATOR` (its name or its number), the one that is on, or the first iPhone there is.
export function iosSimulator(): string {
  requireTool("xcrun", "instale o Xcode com o simulador de iOS");
  const { stdout } = spawnSync("xcrun", ["simctl", "list", "devices", "available"], { encoding: "utf8" });
  return chooseSimulator(stdout, process.env.IOS_SIMULATOR?.trim() ?? "");
}
export function chooseSimulator(list: string, wanted: string): string {
  const all = [...list.matchAll(/^ {4}(.+) \(([0-9A-F-]{36})\) \((\w+)\)/gm)].map(([, name = "", id = "", state = ""]) => ({ name, id, on: state === "Booted" }));
  const found = wanted === "" ? all.find((one) => one.on) ?? all.find((one) => one.name.startsWith("iPhone")) : all.find((one) => one.id === wanted || one.name === wanted);
  if (found === undefined) throw new Error(wanted === "" ? "nenhum simulador de iPhone (Xcode, Settings, Components traz o iOS)" : `nenhum simulador "${wanted}" (xcrun simctl list devices available)`);
  return found.id;
}

// Built on any system. Returns the folder that goes to the PC.
export function buildWindowsApp(app: AppBuild): string {
  const name = fileName(app.name), folder = join(app.out, name), resources = join(folder, "resources");
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(resources, { recursive: true });
  const about = join(app.out, "about.s");
  makeIcon(app, "windows", about);
  const program = linkWindowsLibrary(createToolchain(app.out), {
    entry: app.entry, name, shared: false, outputDirectory: ".", optimize: app.opt ?? "O2", window: true, sources: [about],
  });
  renameSync(program, join(folder, name + ".exe"));
  putResources(app, resources);
  // What `native-app` asks of the build: the folder of the app is named after its id.
  writeFileSync(join(resources, "app.txt"), app.id + "\n" + (app.scheme === undefined ? "" : checkScheme(app.scheme) + "\n"));
  return folder;
}

export function buildAndroidApp(app: AndroidBuild): string {
  const kind = app.release ? "release" : "debug";
  if (app.icon !== undefined) makeIcon(app, "android", join(app.out, "res"));
  runAndroidHost(app, app.release ? [":app:assembleRelease", "-x", "lintVitalAnalyzeRelease", "-x", "lintVitalReportRelease", "-x", "lintVitalRelease"] : [":app:assembleDebug"]);
  const apk = join(app.out, `app/outputs/apk/${kind}/app-${kind}.apk`);
  if (!existsSync(apk)) throw new Error(`o Gradle nao deixou o APK em ${apk}`);
  return apk;
}
export const androidSdk = (): string => process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? join(homedir(), process.platform === "darwin" ? "Library/Android/sdk" : "Android/Sdk");
// Tasks of the Gradle project of the host, which is told what is of the app (host/app/build.gradle.kts says what each one is).
export function runAndroidHost(app: AndroidBuild, tasks: string[]): void {
  requireTool("gradle", "instale o Gradle (`brew install gradle`) para construir o app Android");
  const host = app.host ?? androidHost(), sdk = androidSdk();
  const props = {
    ...androidTools(), ntuiEntry: app.entry, ntuiAppId: app.id, ntuiAppName: app.name, ntuiOut: app.out, ntuiAbi: app.abi ?? "arm64-v8a", ntuiOpt: app.opt ?? "O2",
    ntuiVersion: versionOf(app), ntuiVersionCode: String(androidVersionCode(versionOf(app))), ...(app.icon === undefined ? {} : { ntuiRes: join(app.out, "res") }),
    ...(app.program === undefined ? {} : { ntuiProgram: app.program }), ...(app.launcher === undefined ? {} : { ntuiLauncher: app.launcher }),
    ntuiPermissions: (app.android?.permissions ?? []).join(","),
    ...(app.scheme === undefined ? {} : { ntuiScheme: checkScheme(app.scheme) }),
  };
  runTool("gradle", [
    "--no-daemon", "--console=plain", "--max-workers=3", "-p", host, "--project-cache-dir", join(app.out, ".gradle"), `-Pkotlin.project.persistent.dir=${join(app.out, ".kotlin")}`,
    ...Object.entries(props).map(([key, value]) => `-P${key}=${value}`), ...tasks,
  ], host, { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, ...javaHome(), ...saysSteps() });
}
// The Activity of a host, with its package: the application id is another thing.
export function androidActivity(host: string): string {
  const java = join(host, "app/src/main/java");
  for (const file of readdirSync(java, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".kt")) continue;
    const text = readFileSync(join(java, file), "utf8"), owner = /\bclass\s+(\w+)[\s\S]*?\bexternal fun nativeRenderFrame\b/.exec(text), folder = /^\s*package\s+([\w.]+)/m.exec(text);
    if (owner && folder) return `${folder[1]}.${owner[1]}`;
  }
  throw new Error(`nenhuma Activity com nativeRenderFrame em ${java}`);
}
export function openAndroidApp(apk: string, id: string, activity: string, device = androidDevice()): void {
  runTool("adb", ["-s", device, "install", "-r", apk], dirname(apk));
  runTool("adb", ["-s", device, "shell", "am", "start", "-n", `${id}/${activity}`], dirname(apk));
}
export function androidDevice(): string {
  const chosen = process.env.ANDROID_SERIAL?.trim();
  if (chosen) return chosen;
  requireTool("adb", "instale o Android platform-tools (`brew install --cask android-platform-tools`)");
  const list = spawnSync("adb", ["devices"], { encoding: "utf8" }).stdout ?? "", first = /^(\S+)\tdevice$/m.exec(list)?.[1];
  if (first === undefined) throw new Error("nenhum aparelho Android conectado (`adb devices` vazio); conecte o aparelho ou suba um emulador");
  return first;
}
// The Kotlin of the host is built by Java 17, and Gradle takes the newest one there is when nobody chooses.
function javaHome(): Record<string, string> {
  if (process.env.JAVA_HOME || process.platform !== "darwin") return {};
  const found = spawnSync("/usr/libexec/java_home", ["-v", "17"], { encoding: "utf8" }), home = (found.stdout ?? "").trim();
  return found.status === 0 && existsSync(home) ? { JAVA_HOME: home } : {};
}

function makeIcon(app: AppBuild, system: "macos" | "windows" | "android" | "ios", to: string): void {
  runTool("bun", [join(import.meta.dir, "icon.ts"), app.icon ?? "", system, to, versionOf(app)], dirname(app.entry));
}
const versionOf = (app: AppBuild): string => app.version ?? "1.0.0";
// What Android compares to know which of two builds is the new one.
export const androidVersionCode = (version: string): number => versionNumbers(version).reduce((sum, part) => sum * 1000 + part, 0) || 1;

const escapeXml = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function requireTool(command: string, hint: string): void {
  if (Bun.which(command) === null) throw new Error(`"${command}" nao encontrado no PATH: ${hint}`);
}
export function runTool(command: string, args: string[], cwd: string, env: Record<string, string> = {}): void {
  mkdirSync(cwd, { recursive: true });
  const done = spawnSync(command, args, { cwd: resolve(cwd), env: { ...process.env, ...env }, stdio: "inherit" });
  if (done.status !== 0) throw new Error(`comando falhou: ${[command, ...args].join(" ").slice(0, 300)}${done.error ? `\n${done.error.message}` : ""}`);
}
