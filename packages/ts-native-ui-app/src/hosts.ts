// Puts an app in a window: from the `.tsx` of the app to what the system opens. One function by system, and they share what an app is.
//   macOS    the library of the app and `ts-native-ui-macos/host/main.swift`, in a bundle
//   Windows  one program (`ts-native-ui-windows/src/window.ts` is inside of it) and a folder of resources
//   Android  the Gradle project `ts-native-ui-android/host`
// `ts-native build|run` and `scripts/run-example.ts` use it. `ts-native eject` gives a project its own copy of a host, passed here as `host`.
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { AndroidSettings } from "./android-permissions.ts";
import { versionNumbers } from "./icon.ts";
import { createToolchain } from "@meedwire/ts-native-module-kit/toolchain";
import { linkWindowsLibrary } from "@meedwire/ts-native-module-kit/windows";
import { LiveServer } from "./live/server.ts";
import { fileOf } from "./packages.ts";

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
  // What compiles, in the place of the compiler this package came with.
  compileWith?: string[];
}
export interface AndroidBuild extends AppBuild { abi?: "arm64-v8a" | "armeabi-v7a"; release?: boolean;
  // The assembly of the app, when it was compiled before.
  program?: string }

const COMPILER = fileOf("@meedwire/ts-native-compiler", "src/cli.ts"), FACES = fileOf("@meedwire/ts-native-ui-engine", "src/text/generated");
export const macHost = (): string => fileOf("@meedwire/ts-native-ui-macos", "host");
export const androidHost = (): string => fileOf("@meedwire/ts-native-ui-android", "host");
// What a copy of the Android host needs to build with no `ts-native`: the compiler and the bitmaps of the fonts.
export const androidTools = (): { ntuiCompiler: string; ntuiFaces: string } => ({ ntuiCompiler: COMPILER, ntuiFaces: FACES });
export const fileName = (name: string): string => name.replace(/[^\w.-]+/g, "-");

// The pictures and fonts a window reads while it runs. `src` of a picture is from the folder of the app, and only `assets` goes with it.
function putResources(app: AppBuild, faces: string, pictures: string): void {
  mkdirSync(faces, { recursive: true });
  const folder = dirname(app.entry);
  for (const file of readdirSync(FACES)) if (file.endsWith(".a8.bin")) copyFileSync(join(FACES, file), join(faces, file));
  rmSync(join(pictures, "assets"), { recursive: true, force: true });
  for (const at of [folder, join(folder, "app")]) if (existsSync(join(at, "assets"))) cpSync(join(at, "assets"), join(pictures, "assets"), { recursive: true });
}

// What makes the library that `putMacApp` puts in a bundle.
export const macCompile = (app: AppBuild): string[] => ["-o", join(app.out, "app.dylib"), "--artifact=shared", "--platform=darwin", "--module=NativeApp", "-" + (app.opt ?? "O2")];
export function buildMacApp(app: AppBuild): string {
  mkdirSync(app.out, { recursive: true });
  const [command = "bun", ...rest] = app.compileWith ?? ["bun", COMPILER, "compile"];
  runTool(command, [...rest, app.entry, ...macCompile(app)], dirname(app.entry));
  return putMacApp(app);
}
export function putMacApp(app: AppBuild): string {
  const bundle = join(app.out, fileName(app.name) + ".app"), inside = (path: string): string => join(bundle, "Contents", path), library = join(app.out, "app.dylib");
  for (const part of ["MacOS", "Frameworks", "Resources"]) mkdirSync(inside(part), { recursive: true });
  copyFileSync(library, inside("Frameworks/app.dylib"));
  const source = join(app.host ?? macHost(), "main.swift"), program = inside("MacOS/app"), written = existsSync(program) ? statSync(program).mtimeMs : 0;
  // The compiler writes the module of the library again only when a function of it changed.
  if (written < Math.max(statSync(source).mtimeMs, statSync(join(app.out, "NativeApp.swiftmodule")).mtimeMs)) {
    runTool("xcrun", ["swiftc", "-O", "-swift-version", "5", "-target", `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos14.0`, "-I", app.out, source, library, "-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks", "-o", program], app.out);
  }
  putResources(app, inside("Resources"), inside("Resources/app-assets"));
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
${bar ? `<key>LSUIElement</key><true/>
<key>NtuiMenuBar</key><dict><key>Symbol</key><string>${escapeXml(bar.symbol)}</string><key>Width</key><real>${bar.width}</real><key>Height</key><real>${bar.height}</real></dict>
` : ""}</dict></plist>
`);
  runTool("codesign", ["--force", "--deep", "--sign", app.mac?.sign ?? "-", bundle], app.out);
  return bundle;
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
export async function developMacApp(app: AppBuild, root: string, open: (bundle: string) => void = openMacApp): Promise<LiveServer> {
  mkdirSync(app.out, { recursive: true });
  const server = new LiveServer({ entry: app.entry, root, platform: "darwin", compile: macCompile({ ...app, opt: "O0" }), open: () => open(putMacApp(app)) });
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
  putResources(app, resources, resources);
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
    ...(app.program === undefined ? {} : { ntuiProgram: app.program }), ntuiPermissions: (app.android?.permissions ?? []).join(","),
  };
  runTool("gradle", [
    "--no-daemon", "--console=plain", "--max-workers=3", "-p", host, "--project-cache-dir", join(app.out, ".gradle"), `-Pkotlin.project.persistent.dir=${join(app.out, ".kotlin")}`,
    ...Object.entries(props).map(([key, value]) => `-P${key}=${value}`), ...tasks,
  ], host, { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, ...javaHome() });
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

function makeIcon(app: AppBuild, system: "macos" | "windows" | "android", to: string): void {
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
