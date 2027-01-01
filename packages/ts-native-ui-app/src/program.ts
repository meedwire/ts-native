// The program that puts an app in a window: the pages of `app/` (or the component the entry exports), its CSS, fonts and icons, and what
// the host calls. Everything a host passes is a whole number: lengths in thousandths of a px, times in ms and us since the host started.
import { dirname, isAbsolute, relative, resolve } from "path";
import ts from "typescript";
import { collectRouterRouteFiles, locateRouterAppDirFromSeed, registerExportedSymbolPrefix, registerHostJobsFunction, registerHostTickFunction } from "@meedwire/ts-native-compiler/provider";
import { appDirOf, createAppFontParts } from "./app-font-module.ts";
import { fontDeclarations, namedPoints, namedWords } from "./font-faces.ts";
import { changesCase, hasBar, hasDrawer, opensRoutesInCards, opensRoutesInModals, opensRoutesInWindows, opensWindows, paintsSystemBar, namesLanguage, showsDates, showsFarPictures, packageSources, showsLegends, showsLists, showsSelects, showsTables, takesPictures, sourcesOf, worksUnseen, writesLinks } from "./app-sources.ts";
import { routeCss } from "./route-css.ts";
import { writeSheet } from "./engine-in-bun.ts";
import { refuseEntry, readEntry, readStylesheets, relativeModuleSpecifier, rootRedirect } from "./entry.ts";
import type { VirtualModule, VirtualModuleContext } from "./index.ts";
import { fileOf } from "./packages.ts";
import { routeTypesOf } from "./route-types.ts";
import { createSvgAssetParts } from "./svg-asset-module.ts";

// By number: the faces of `text/faces.ts`.

// TYPES: what the app says of its addresses, for the compiler to check.
interface PageParts { imports: string[]; setup: string; root: string; types: string }

// What a page is called in each layout around it: the folder of the next layout, or its own file, from the folder of the layout.
export function screenNames(layouts: readonly string[], page: string): string[] {
  return layouts.map((layout, i) => relative(dirname(layout), i + 1 < layouts.length ? dirname(layouts[i + 1]!) : page.replace(/\.tsx?$/, "")).replaceAll("\\", "/"));
}

function routedPages(entry: string, from: string): PageParts | undefined {
  const appDir = locateRouterAppDirFromSeed(entry), found = appDir ? collectRouterRouteFiles({ routeDir: appDir }) : undefined, all = found?.routes ?? [];
  if (found === undefined || all.length === 0) return undefined;
  if (found.errors.length > 0) throw new Error(found.errors.join("\n"));
  const imports = [`import { RoutedPage, setRoutes } from ${JSON.stringify(relativeModuleSpecifier(from, fileOf("@meedwire/ts-native-ui-engine", "src/box-tree/routes.tsx")))};`];
  const names = new Map<string, string>();
  const nameOf = (file: string): string => {
    const known = names.get(file);
    if (known !== undefined) return known;
    const name = `__ntui_page_${names.size}`;
    names.set(file, name);
    imports.push(`import { default as ${name} } from ${JSON.stringify(relativeModuleSpecifier(from, file))};`);
    return name;
  };
  const home = all.find((route) => route.routePath === "/"), redirect = home ? rootRedirect(home.sourcePath) : undefined;
  if (redirect !== undefined && !all.some((route) => route.routePath === redirect && route !== home && route.params.length === 0)) {
    refuseEntry("redirectTo names no other page with a fixed address");
  }
  const rows = all.filter((route) => route !== home || redirect === undefined).map((route) =>
    `  { path: ${JSON.stringify(route.routeKind === "not-found" ? "" : route.routePath)}, layouts: [${route.layoutChain.map(nameOf).join(", ")}], names: ${JSON.stringify(screenNames(route.layoutChain, route.sourcePath))}, page: ${nameOf(route.sourcePath)} },`);
  return { imports, setup: `  setRoutes([\n${rows.join("\n")}\n  ], ${JSON.stringify(redirect ?? "")});\n`, root: "jsx(RoutedPage, {})", types: routeTypesOf(appDir!, all) };
}

function onePage(entry: string, from: string): PageParts {
  return { imports: [`import __ntui_app from ${JSON.stringify(relativeModuleSpecifier(from, entry))};`], setup: "", root: "jsx(__ntui_app, {})", types: "" };
}

// The class whose methods the program is: the Activity of the host.
// The words a date field says, from the `Intl` of the program: 22 November 2023, 23:00 and the names, in a language of the system among those
// that the app names, or among all that there are when it names none.
function dateWords(named: boolean): string {
  const form = (options: string): string => `new Intl.DateTimeFormat(undefined, { timeZone: "UTC", ${options} })`;
  const cited = named ? "" : `    if (months.length === 0) { new Intl.DateTimeFormat("pt-BR"); new Intl.DateTimeFormat("pt-PT"); new Intl.DateTimeFormat("es"); new Intl.DateTimeFormat("en-US"); new Intl.DateTimeFormat("en-GB"); }\n`;
  return `  {
    const date = ${form('day: "2-digit", month: "2-digit", year: "numeric"')}, time = ${form('hour: "2-digit", minute: "2-digit"')};
    const month = ${form('month: "long"')}, week = ${form('weekday: "narrow"')};
    const months: string[] = [], days: string[] = [];
    for (let i = 0; i < 12; i++) months.push(month.format(1672531200000 + i * 2678400000));
    for (let i = 0; i < 7; i++) days.push(week.format(1672531200000 + i * 86400000));
${cited}    useDates(date.format(1700611200000), time.format(1672614000000), months.join(","), days.join(","));
  }
`;
}
function activityIn(javaRoot: string): string | undefined {
  for (const file of ts.sys.readDirectory(javaRoot, [".kt"])) {
    const text = ts.sys.readFile(file) ?? "", owner = /\bclass\s+(\w+)[\s\S]*?\bexternal fun nativeRenderFrame\b/.exec(text), folder = /^\s*package\s+([\w.]+)/m.exec(text);
    if (owner && folder) return `${folder[1]}.${owner[1]}`;
  }
  return undefined;
}

const SHEET = "__NTUI_SHEET__";
const COMMON = `
const shown = new QuadWindow((): UINode => __NTUI_ROOT__, readSheet(__NTUI_SHEET__));
let ready = false;
function __ntui_ready(): void {
  if (ready) return;
  ready = true;
__NTUI_SETUP__}
// The compiler runs the timers that are due at the start of this one.
function __ntui_timers_ran(_count: number): void {}
export function ntui_tick(): number {
  __ntui_jobs();
  return 0;
}
// What the page left after an \`await\` runs here: the compiler writes it, if the app has promises. As in a browser, at the end of each event.
function __ntui_jobs(): void {}
// A promise that failed and that nothing handled, once those have run. The compiler takes this out of an app that has no promises.
function __ntui_rejected(error: unknown, place: string): void { logRejection(error, place); }
// And a timer. The compiler takes this out of an app that has none.
function __ntui_timer_failed(error: unknown): void { logTimerError(error); }
function __ntui_frame(ms: number, us: number): number {
  workStarts();
  try {
    const wait = __ntui_drawn(ms, us);
    workEnds(true);
    return wait;
  } catch (error) { logFrameError(error); throw error; }
}
function __ntui_drawn(ms: number, us: number): number {
  __ntui_ready();
  ntui_tick();
  const wait = shown.frame(ms + us / 1000);
  __ntui_jobs();
  // What the frame started and waited for may have changed the page that was just drawn.
  return hasChangedWatchers() || shown.pictures.news ? 0 : wait;
}
function __ntui_pointer(what: number, id: number, x: number, y: number, ms: number, mouse: number): void {
  workStarts();
  shown.screen?.pointer(what, id, x / 1000, y / 1000, ms, mouse !== 0);
  __ntui_jobs();
  workEnds(false);
}
function __ntui_wheel(x: number, y: number, dx: number, dy: number): void {
  shown.screen?.wheel(x / 1000, y / 1000, dx / 1000, dy / 1000);
  __ntui_jobs();
}
function __ntui_key(code: number, modifiers: number): number {
  workStarts();
  const taken = shown.screen?.key(code, modifiers) === true;
  __ntui_jobs();
  workEnds(false);
  return taken ? 1 : 0;
}
// Text comes as the bytes of its UTF-8, one by one: \`what\` says it is all there. 0 = put it in the field, 1 = show it as not certain yet, 2 = what is shown is certain, 3 = it was pasted.
function __ntui_text(what: number): void {
  const text = ntuiInputCompositionText(), screen = shown.screen;
  ntuiInputCompositionBegin();
  if (screen === undefined) return;
  if (what === 0) screen.insert(text);
  else if (what === 1) screen.compose(text);
  else if (what === 3) screen.paste(text);
  else screen.commit();
  __ntui_jobs();
}
// 1 selects everything, 2 undoes, 3 does it again.
function __ntui_command(what: number): void {
  if (what === 1) shown.screen?.selectAll();
  else shown.screen?.undo(what === 3);
  __ntui_jobs();
}
// A modal closes before the page behind it goes anywhere.
function __ntui_back(): number {
  if (shown.screen?.closeModal() === true) { __ntui_jobs(); return 1; }
  if (!canGoBack()) return 0;
  back();
  __ntui_jobs();
  return 1;
}
`;

const ANDROID = `
const __ntui_log = foreign.lib("log").fn<(priority: i32, tag: string, text: string) => i32>("__android_log_write");
// The console of an app goes nowhere on Android: what ends it is said in the log of the system first.
function __ntui_said(error: unknown): void { __ntui_log(6, "NTUI", "uncaught: " + (error instanceof Error ? error.message : String(error))); }
function __ntui_said_tick(): void {
  try { ntui_tick(); } catch (error) { __ntui_said(error); throw error; }
}
const __ntui_wait_timers = foreign.lib("c").fn<() => i32>("ntsc_timer_wait_ready_host");
@jni.class("__NTUI_CLASS__")
export class __NtuiHost {
  @jni.method({ args: "explicit" })
  static nativeInit(env: JNIEnv, host: jobject, assets: jobject): void {
    setErrorLog((text: string): void => { __ntui_log(6, "NTUI", text); });
    setQuadAssets(env, assets);
    setProgramFolder(ntuiInputCompositionText());
    ntuiInputCompositionBegin();
    __ntui_set_native_env(env);
    __ntui_set_native_host(quadPinned(env, host));
    setSystemLetters(androidLetters(env));
    __ntui_ready();
  }
  @jni.method({ args: "explicit" })
  static nativeSurface(env: JNIEnv, host: jobject, surface: jobject): JInt { return (shown.attach(quadWindowFromJava(env, surface)) ? 1 : 0) as JInt; }
  // The view that the components of the system go in. 0 = the app has none.
  @jni.method({ args: "explicit" })
  static nativeNatives(env: JNIEnv, host: jobject, container: jobject): JInt {
    if (!usesNativeViews()) return 0 as JInt;
    shown.showNatives(androidNatives(env, quadPinned(env, container)));
    return 1 as JInt;
  }
  @jni.method() static nativeNativeAt(x: number, y: number): JInt { return (shown.screen?.nativeAt(x / 1000, y / 1000) === true ? 1 : 0) as JInt; }
  @jni.method() static nativeSurfaceLost(): void { shown.detach(); }
  @jni.method() static nativeResize(width: number, height: number, scale: number, left: number, top: number, right: number, bottom: number): void { shown.resize(width, height, scale / 1000, left, top, right, bottom); }
  @jni.method() static nativeRenderFrame(ms: number, us: number): JInt { return __ntui_frame(ms, us) as JInt; }
  @jni.method() static nativeTick(): void { __ntui_said_tick(); }
  @jni.method() static nativeFrameGc(): void { collectAfterFrame(); }
  @jni.method() static nativeIdleGc(rested: number): JInt {
    if (shown.rest(rested !== 0, 1)) return 1 as JInt;
    if (rested !== 0) forgetLoadedCode();
    return 0 as JInt;
  }
  @jni.method() static nativePointer(what: number, id: number, x: number, y: number, ms: number, mouse: number): void { __ntui_pointer(what, id, x, y, ms, mouse); }
  @jni.method() static nativeWheel(x: number, y: number, dx: number, dy: number): void { __ntui_wheel(x, y, dx, dy); }
  @jni.method() static nativeKey(code: number, modifiers: number): JInt { return __ntui_key(code, modifiers) as JInt; }
  @jni.method() static nativeTextByte(byte: number): void { ntuiInputCompositionPushByte(byte); }
  @jni.method() static nativeText(what: number): void { __ntui_text(what); }
  @jni.method() static nativeCommand(what: number): void { __ntui_command(what); }
  @jni.method() static nativeTyping(): JInt { return (shown.screen?.typing === true ? 1 : 0) as JInt; }
  @jni.method() static nativeLight(): JInt { return ((shown.light ? 1 : 0) + (shown.lightBelow ? 2 : 0)) as JInt; }
  @jni.method() static nativeCover(height: number): void { shown.screen?.cover(height / 1000); }
  @jni.method() static nativeBack(): JInt { return __ntui_back() as JInt; }
}
// The thread that waits for a timer runs no code with values: it would race the collector. The name is the one JNI gives the method.
function __NTUI_JNI__nativeTimersWaitReady(): i32 { return __ntui_wait_timers(); }
abi.c(__NTUI_JNI__nativeTimersWaitReady);
`;

// Only of an app that is being developed (`live/client.ts`): the compiler puts in the body of the function what a change gives to variables.
const LIVE = `
function __ntsc_live_applied(): void {}
startLive({
  channel: __NTUI_CHANNEL__,
  applied: (): void => { __ntsc_live_applied(); shown.screen?.again(); },
  sheet: (sheet: string, rules: string, words: string[], numbers: number[]): void => {
    shown.sheet = readSheet(sheet, rules, words, numbers);
    if (shown.screen === undefined) return;
    shown.screen.sheet = shown.sheet;
    shown.screen.again();
  },
});
`;

// What the host of macOS calls (`ts-native-ui-macos/host/main.swift`). A string goes in as in `__ntui_text` and comes out byte by byte.
const MACOS = `
const __ntui_encoder = new TextEncoder();
let __ntui_copied = __ntui_encoder.encode("");
function ntui_host_start(layer: usize): i32 {
  setPictureReader({ open: readPicture, state: readState, close: leavePicture });
  setSystemLetters(macLetters());
  __ntui_ready();
  return shown.attach(layer) ? 1 : 0;
}
function ntui_host_resize(width: i32, height: i32, scale: i32): void { shown.resize(width, height, scale / 1000); }
function ntui_host_frame(ms: i32, us: i32): i32 { return __ntui_frame(ms, us); }
function ntui_host_frame_gc(): void { collectAfterFrame(); }
// An app out of view draws nothing: only its timers run.
function ntui_host_tick(): void { ntui_tick(); }
function ntui_host_visible(on: i32): void { __ntui_set_visible(on !== 0); }
function ntui_host_idle_gc(rested: i32): i32 { return shown.rest(rested !== 0, 1) ? 1 : 0; }
function ntui_host_pointer(what: i32, id: i32, x: i32, y: i32, ms: i32, mouse: i32): void { __ntui_pointer(what, id, x, y, ms, mouse); }
function ntui_host_wheel(x: i32, y: i32, dx: i32, dy: i32): void { __ntui_wheel(x, y, dx, dy); }
function ntui_host_key(code: i32, modifiers: i32): i32 { return __ntui_key(code, modifiers); }
function ntui_host_text_byte(byte: i32): void { ntuiInputCompositionPushByte(byte); }
function ntui_host_text(what: i32): void { __ntui_text(what); }
function ntui_host_command(what: i32): void { __ntui_command(what); }
function ntui_host_cover(height: i32): void { shown.screen?.cover(height / 1000); }
// The view that the components of the system go in. 0 = the app has none.
function ntui_host_natives(container: usize): i32 {
  if (!usesNativeViews()) return 0;
  shown.showNatives(macNatives(container, (): number => shown.scale));
  return 1;
}
function ntui_host_native_at(x: i32, y: i32): i32 { return shown.screen?.nativeAt(x / 1000, y / 1000) === true ? 1 : 0; }
function ntui_host_typing(): i32 { return shown.screen?.typing === true ? 1 : 0; }
function ntui_host_copy(cut: i32): i32 {
  __ntui_copied = __ntui_encoder.encode(shown.screen?.copy(cut !== 0) ?? "");
  __ntui_jobs();
  return __ntui_copied.length;
}
function ntui_host_copied(at: i32): i32 { return __ntui_copied[at] ?? 0; }
abi.c(ntui_host_start);
abi.c(ntui_host_resize);
abi.c(ntui_host_frame);
abi.c(ntui_host_frame_gc);
abi.c(ntui_host_tick);
abi.c(ntui_host_visible);
abi.c(ntui_host_idle_gc);
abi.c(ntui_host_pointer);
abi.c(ntui_host_wheel);
abi.c(ntui_host_key);
abi.c(ntui_host_text_byte);
abi.c(ntui_host_text);
abi.c(ntui_host_command);
abi.c(ntui_host_typing);
abi.c(ntui_host_natives);
abi.c(ntui_host_native_at);
abi.c(ntui_host_cover);
abi.c(ntui_host_copy);
abi.c(ntui_host_copied);
`;

// What the program of the window calls when the system opened the app for work with no window (`NATIVE_BACKGROUND` in `main.swift`).
const MACOS_UNSEEN = `
function ntui_host_unseen(): void { ntui_tick(); }
abi.c(ntui_host_unseen);
`;

// The window of Windows is in the same program (`ts-native-ui-windows/src/window.ts`): the last thing it does is to open it.
const WINDOWS = `
runWindow(shown, (ms: number, us: number): number => __ntui_frame(ms, us), __ntui_jobs, (): void => { ntui_tick(); });
`;

const WINDOWS_UNSEEN = `
if (opened() !== undefined) runUnseen((): void => { ntui_tick(); });
else {${WINDOWS}}`;

// The window of iOS is in the same program too (`ts-native-ui-ios/src/window.ts`), and never comes back either.
const IOS = `
setSystemLetters(macLetters());
runWindow(shown, { frame: __ntui_frame, tick: ntui_tick, jobs: __ntui_jobs, visible: __ntui_set_visible });
`;

// On a phone the system opens the same program, and the package asks for the turns that a window would give.
const PHONE_UNSEEN = `
driveBackground((): void => { ntui_tick(); });
`;

export interface AppProgram { module: VirtualModule; css: string }

export function createProgram(context: VirtualModuleContext): VirtualModule[] {
  const made = describeProgram(context);
  return made === undefined ? [] : [{ ...made.module, source: made.module.source.replace(SHEET, () => { const { sheet, rules, words, numbers } = writeSheet(made.css); return [sheet, rules, words, numbers].map((one) => JSON.stringify(one)).join(", "); }) }];
}

// The program with a mark where the stylesheet goes: while an app is developed, a new sheet goes in it as it runs, and any other difference is
// another program.
export function describeProgram(context: VirtualModuleContext): AppProgram | undefined {
  if (context.artifactMode !== "shared") return undefined;
  const entry = ts.sys.resolvePath(context.entryPath), text = ts.sys.readFile(entry), env = context.env ?? process.env;
  if (!text) return undefined;
  const about = readEntry(entry, text);
  if (about.ownHost) return undefined;
  const from = `${entry}.__ntui_program.ts`, of = (owner: string, path: string): string => JSON.stringify(relativeModuleSpecifier(from, fileOf(owner, `src/${path}`)));
  const engine = (path: string): string => of("@meedwire/ts-native-ui-engine", path), gpu = (path: string): string => of("@meedwire/ts-native-ui-gpu", path);
  const pages = about.component ? onePage(entry, from) : routedPages(entry, from);
  if (pages === undefined) return undefined;
  registerExportedSymbolPrefix("ntui_");
  registerHostTickFunction("ntui_tick", "__ntui_timers_ran", "__ntui_timer_failed");
  registerHostJobsFunction("__ntui_jobs", "__ntui_rejected");

  const { css: written, dirs } = readStylesheets(entry, about.cssSpecifiers, context.compilerOptions as ts.CompilerOptions, context.projectRoot);
  const sources = sourcesOf(appDirOf(entry)), modals = opensRoutesInModals(sources), cards = opensRoutesInCards(sources), drawer = hasDrawer(sources), bar = hasBar(sources);
  const css = routeCss(sources) + written;
  let said: Set<string> | undefined;
  const fontDirs = [...dirs, appDirOf(entry)], fonts = fontDeclarations(css, fontDirs), baked = createAppFontParts(fonts, from, fontDirs, fonts.length > 0 ? namedPoints(css, sources) : undefined, () => said ??= namedWords(css, sources)), icons = createSvgAssetParts(appDirOf(entry), from, css, sources);
  let setup = (baked.words ? "  showIconWords();\n" : "") + baked.registerCalls + icons.registerCalls;
  for (const font of baked.registerCalls === "" ? [] : fonts) setup += `  __ntui_app_face(${JSON.stringify(font.family)}, ${font.weight}, ${JSON.stringify(font.style)}, ${JSON.stringify(font.assetPath)});\n`;
  setup += pages.setup;

  // What downloads a picture goes in only for an app that may show one.
  const far = showsFarPictures(css, sources);
  if (far) setup += "  shown.pictures.net = farPictures;\n";

  // What opens a link goes in only for an app that has one.
  const links = writesLinks(sources);
  if (links) setup += "  setLinks((address: string): void => { if (isInternalHref(address)) openPath(address); else openLink(address); });\n";

  // The layout of a table, only for an app that has one, in its pages or in a component it brings.
  const brought = packageSources(appDirOf(entry), sources);
  const tables = showsTables(css, sources) || showsTables("", brought);
  if (tables) setup += "  useTables();\n";
  const captures = takesPictures(sources) || takesPictures(brought);
  if (captures) setup += "  startCaptures(shown);\n";
  const selects = showsSelects(sources) || showsSelects(brought), lists = showsLists(css, sources) || showsLists("", brought);
  const dates = showsDates(sources) || showsDates(brought);
  // A date field takes what a <select> takes, for its calendar, and asks `useDates` for both.
  if (dates) setup += dateWords(namesLanguage(sources) || namesLanguage(brought));
  else if (selects) setup += "  useSelects();\n";
  if (lists) setup += "  useLists();\n";
  const legends = showsLegends(sources) || showsLegends(brought);
  if (legends) setup += "  useLegends();\n";
  const cases = changesCase(css, sources) || changesCase("", brought);
  if (cases) setup += "  useLetterCases();\n";

  const android = context.platform === "android", owner = android ? activityIn(env.NTUI_ANDROID_JAVA_ROOT ?? resolve(dirname(entry), "android/app/src/main/java")) : undefined;
  if (android && owner === undefined) refuseEntry("no Activity with `external fun nativeRenderFrame`");
  const imports = [
    'import "native:string";',
    'import { __ntui_set_native_env, __ntui_set_native_host, __ntui_set_visible, back, canGoBack, hasChangedWatchers, workEnds, workStarts, type UINode } from "@meedwire/ts-native-ui";',
    'import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";',
    `import { QuadWindow } from ${gpu("quad-window.ts")};`,
    `import { readSheet } from ${engine("box-tree/ready-sheet.ts")};`,
    `import { logFrameError, logRejection, logTimerError } from ${engine("box-tree/screen.ts")};`,
    `import { ntuiInputCompositionBegin, ntuiInputCompositionPushByte, ntuiInputCompositionText } from ${engine("input/text-editing.ts")};`,
    ...pages.imports, baked.importLines, icons.importLines,
  ];
  if (links) imports.push(`import { setLinks } from ${engine("box-tree/screen.ts")};`, 'import { isInternalHref, openPath } from "@meedwire/ts-native-ui";', `import { openLink } from ${JSON.stringify(relativeModuleSpecifier(from, fileOf("@meedwire/native-app", "src/index.ts")))};`);
  if (tables) imports.push(`import { useTables } from ${engine("box-tree/table-layout.ts")};`);
  if (captures) imports.push(`import { startCaptures } from ${gpu("window-capture.ts")};`);
  if (dates) imports.push(`import { useDates } from ${engine("box-tree/dates.ts")};`);
  else if (selects) imports.push(`import { useSelects } from ${engine("box-tree/select.ts")};`);
  if (lists) imports.push(`import { useLists } from ${engine("box-tree/ordinals.ts")};`);
  if (legends) imports.push(`import { useLegends } from ${engine("box-tree/legend.ts")};`);
  if (cases) imports.push(`import { useLetterCases } from ${engine("box-tree/letter-case.ts")};`);
  if (far) imports.push(`import { farPictures } from ${gpu("far-pictures.ts")};`);
  if (baked.registerCalls !== "") imports.push(`import { appFontBakeForPath, registerAppFontFace } from ${engine("text/app-fonts.ts")};`);
  if (baked.words) imports.push(`import { showIconWords } from ${engine("box-tree/icon-words.ts")};`);
  if (android) {
    imports.push(
      `import { setErrorLog } from ${engine("box-tree/screen.ts")};`,
      'import { abi, foreign, type i32 } from "native:ffi";',
      'import { jni, type JInt, type JNIEnv, type jobject } from "native:jni";',
      'import { usesNativeViews } from "@meedwire/ts-native-ui/native";',
      `import { androidNatives } from ${of("@meedwire/ts-native-ui-android", "native-layer.ts")};`,
      `import { androidLetters } from ${of("@meedwire/ts-native-ui-android", "system-letters.ts")};`,
      `import { setSystemLetters } from ${engine("box-tree/system-letters.ts")};`,
      `import { forgetLoadedCode, quadPinned, quadWindowFromJava, setProgramFolder, setQuadAssets } from ${gpu("quad-surface.android.ts")};`,
      `import { collectAfterFrame } from ${gpu("quad-gc.ts")};`,
    );
  }
  // More windows go in only for an app that opens them, and where the system has only one they are over the page.
  const macos = context.platform === "darwin", windows = context.platform === "windows", opens = opensWindows(sources), routes = (macos || windows) && opensRoutesInWindows(sources);
  let page = pages.root, first = "";
  if ((macos || windows) && (opens || routes)) {
    imports.push(`import { openWindows } from ${of(macos ? "@meedwire/ts-native-ui-macos" : "@meedwire/ts-native-ui-windows", "extra-windows.ts")};`);
    first = "  openWindows(shown, __ntui_jobs);\n";
    if (routes) {
      imports.push('import { openRoutesInWindows } from "@meedwire/ts-native-ui/route-windows";');
      first += "  openRoutesInWindows();\n";
    }
  } else if (opens) {
    imports.push('import { PageAndWindows, openWindowsInPage } from "@meedwire/ts-native-ui/windows-in-page";');
    first = "  openWindowsInPage();\n";
    page = `jsx(PageAndWindows, { page: ${page} })`;
  }
  // Where the system has windows, the bar of the app is the one of its window.
  if (bar && (macos || windows)) {
    imports.push(`import { startBar } from ${of(macos ? "@meedwire/ts-native-ui-macos" : "@meedwire/ts-native-ui-windows", "title-bar.ts")};`);
    first += "  startBar(shown);\n";
    if (paintsSystemBar(sources)) {
      imports.push(`import { startSystemBar } from ${of(macos ? "@meedwire/ts-native-ui-macos" : "@meedwire/ts-native-ui-windows", "system-bar.ts")};`);
      first += "  startSystemBar(shown);\n";
    }
  }
  // On a phone the system writes over the ends of the window, and the bars go on behind it.
  if (bar && !macos && !windows) {
    imports.push(`import { barStrips } from ${gpu("bar-strips.ts")};`);
    first += "  shown.strips = barStrips;\n";
  }
  if (cards) {
    imports.push('import { openRoutesInCards } from "@meedwire/ts-native-ui/route-cards";');
    first += "  openRoutesInCards();\n";
  }
  if (modals) {
    imports.push('import { PageAndModals, openRoutesInModals } from "@meedwire/ts-native-ui/route-modals";');
    first += "  openRoutesInModals();\n";
    page = `jsx(PageAndModals, { page: ${page} })`;
  }
  setup = first + setup;
  if (macos) {
    imports.push(
      'import { abi, type i32, type usize } from "native:ffi";',
      `import { setPictureReader } from ${gpu("quad-surface.ts")};`,
      `import { leavePicture, readPicture, readState } from ${of("@meedwire/ts-native-ui-macos", "pictures.ts")};`,
      'import { usesNativeViews } from "@meedwire/ts-native-ui/native";',
      `import { macNatives } from ${of("@meedwire/ts-native-ui-macos", "native-layer.ts")};`,
      `import { macLetters } from ${of("@meedwire/ts-native-ui-macos", "system-letters.ts")};`,
      `import { setSystemLetters } from ${engine("box-tree/system-letters.ts")};`,
      `import { collectAfterFrame } from ${gpu("quad-gc.ts")};`,
    );
  }
  if (windows) imports.push(`import { runWindow } from ${of("@meedwire/ts-native-ui-windows", "window.ts")};`);
  // The system also opens an app that works in the background, and then there is no window.
  const unseen = worksUnseen(appDirOf(entry), [...sources, ...brought]);
  if (unseen && windows) imports.push(`import { runUnseen } from ${of("@meedwire/ts-native-ui-windows", "unseen.ts")};`, 'import { opened } from "@meedwire/native-background/opened";');
  if (unseen && !windows && !macos) imports.push('import { driveBackground } from "@meedwire/native-background/tick";');
  const ios = context.platform === "ios" || context.platform === "ios-simulator";
  if (ios) {
    imports.push(
      `import { runWindow } from ${of("@meedwire/ts-native-ui-ios", "window.ts")};`,
      `import { macLetters } from ${of("@meedwire/ts-native-ui-macos", "system-letters.ts")};`,
      `import { setSystemLetters } from ${engine("box-tree/system-letters.ts")};`,
    );
  }
  const faces = baked.registerCalls === "" ? "" : `function __ntui_app_face(family: string, weight: number, style: string, path: string): void {
  const bake = appFontBakeForPath(path);
  if (bake !== undefined) registerAppFontFace(family, weight, style, bake);
}\n`;
  let live = "";
  if (context.live !== undefined) {
    const { channel } = context.live;
    if (!isAbsolute(channel) && !/^\d+:[0-9a-f]{32}:[0-9a-f]{32}$/.test(channel)) refuseEntry("the channel of a live app is port:key:key, or a file with it");
    imports.push(`import { LivePage, startLive } from ${JSON.stringify(relativeModuleSpecifier(from, fileOf("@meedwire/ts-native-ui-app", "src/live/client.ts")))};`);
    live = LIVE.replace("__NTUI_CHANNEL__", () => JSON.stringify(channel));
  }
  const root = context.live === undefined ? page : `jsx(LivePage, { page: ${page} })`;
  const common = COMMON.replace("__NTUI_ROOT__", () => root).replace("__NTUI_SETUP__", () => setup);
  const host = android ? ANDROID.replace("__NTUI_CLASS__", () => owner!).replaceAll("__NTUI_JNI__", () => `Java_${owner!.replaceAll("_", "_1").replaceAll(".", "_")}_`) + (unseen ? PHONE_UNSEEN : "") : macos ? MACOS + (unseen ? MACOS_UNSEEN : "") : windows ? unseen ? WINDOWS_UNSEEN : WINDOWS : ios ? (unseen ? PHONE_UNSEEN : "") + IOS : "";
  // `runWindow` does not come back: what an app that is being developed starts is before it.
  const source = [...imports, pages.types, baked.declarations, faces, common, ...(live === "" ? [] : [live]), host].join("\n");
  return { css, module: { virtualPath: from, source, excludeFromJniMetadata: android, providesSyntheticJniHost: android } };
}
